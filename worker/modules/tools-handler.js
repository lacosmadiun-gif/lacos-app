import { validateDeps } from './contracts.js';

/**
 * Tools & Equipment Inventory Handler
 * Manages workshop tools, machines, loan checkouts (technician field operations), and maintenance logs.
 */
export function createToolsHandler({ sbFetch, ok, err, respond, hasPermission }) {
  validateDeps(
    'createToolsHandler',
    { sbFetch, ok, err, respond, hasPermission },
    ['sbFetch', 'ok', 'err', 'respond', 'hasPermission'],
  );

  async function generateToolCode(env, kategori) {
    let prefix = 'TL';
    if (kategori === 'mesin') prefix = 'MSN';
    else if (kategori === 'power_tools') prefix = 'PWR';
    else if (kategori === 'hand_tools') prefix = 'HND';
    else if (kategori === 'alat_lapangan') prefix = 'LPG';

    const { data } = await sbFetch(env, `/tools?kode_alat=like.${prefix}-*&select=kode_alat&order=kode_alat.desc&limit=1`);
    if (Array.isArray(data) && data.length > 0) {
      const match = data[0].kode_alat.match(/(\d+)$/);
      if (match) {
        const nextNum = parseInt(match[1], 10) + 1;
        return `${prefix}-${String(nextNum).padStart(3, '0')}`;
      }
    }
    return `${prefix}-001`;
  }

  return async function handleTools(request, env, origin, segments, user) {
    const method = request.method;
    const root = segments[0]; // 'tools' | 'tool-loans' | 'tool-maintenances'
    const id = segments[1] || null;
    const sub = segments[2] || null;

    // ── 1. TOOLS CRUD (/tools) ──
    if (root === 'tools') {
      if (!id) {
        if (method === 'GET') {
          const { data: toolsData } = await sbFetch(env, '/tools?order=created_at.desc&limit=500');
          const tools = Array.isArray(toolsData) ? toolsData : [];

          // Enrich with active loans
          const activeToolIds = tools.filter(t => t.status === 'dipinjam').map(t => t.id);
          let activeLoansMap = {};
          if (activeToolIds.length > 0) {
            const { data: loansData } = await sbFetch(
              env,
              `/tool_loans?tool_id=in.(${activeToolIds.join(',')})&status=eq.dipinjam&select=id,tool_id,employee_id,order_id,tanggal_pinjam,rencana_kembali,catatan_pinjam`,
            );
            const loans = Array.isArray(loansData) ? loansData : [];

            // Get employee and order names
            const empIds = [...new Set(loans.map(l => l.employee_id).filter(Boolean))];
            const ordIds = [...new Set(loans.map(l => l.order_id).filter(Boolean))];

            let empMap = {}, ordMap = {};
            if (empIds.length > 0) {
              const { data: emps } = await sbFetch(env, `/employees?id=in.(${empIds.join(',')})&select=id,nik,user_id`);
              const empUsers = (Array.isArray(emps) ? emps : []);
              const userIds = empUsers.map(e => e.user_id).filter(Boolean);
              let userMap = {};
              if (userIds.length > 0) {
                const { data: users } = await sbFetch(env, `/users?id=in.(${userIds.join(',')})&select=id,nama`);
                (Array.isArray(users) ? users : []).forEach(u => { userMap[u.id] = u.nama; });
              }
              empUsers.forEach(e => { empMap[e.id] = userMap[e.user_id] || e.nik || 'Karyawan'; });
            }

            if (ordIds.length > 0) {
              const { data: ords } = await sbFetch(env, `/orders?id=in.(${ordIds.join(',')})&select=id,nomor_order,customer_nama`);
              (Array.isArray(ords) ? ords : []).forEach(o => { ordMap[o.id] = o; });
            }

            loans.forEach(l => {
              activeLoansMap[l.tool_id] = {
                ...l,
                employee_nama: empMap[l.employee_id] || '-',
                order_nomor: ordMap[l.order_id]?.nomor_order || '-',
                order_customer: ordMap[l.order_id]?.customer_nama || '-',
              };
            });
          }

          const result = tools.map(t => ({
            ...t,
            active_loan: activeLoansMap[t.id] || null,
          }));

          return ok(result, origin);
        }

        if (method === 'POST') {
          const body = await request.json();
          const nama = String(body.nama || '').trim();
          const kategori = String(body.kategori || 'hand_tools').trim();
          if (!nama) return err('Nama alat / mesin wajib diisi', 400, origin);

          let kode_alat = String(body.kode_alat || '').trim();
          if (!kode_alat) {
            kode_alat = await generateToolCode(env, kategori);
          }

          const payload = {
            kode_alat,
            nama,
            kategori,
            merk_model: body.merk_model ? String(body.merk_model).trim() : null,
            serial_number: body.serial_number ? String(body.serial_number).trim() : null,
            lokasi_penyimpanan: body.lokasi_penyimpanan ? String(body.lokasi_penyimpanan).trim() : null,
            kondisi: body.kondisi || 'baik',
            status: body.status || 'tersedia',
            harga_beli: body.harga_beli != null ? Number(body.harga_beli) : null,
            tanggal_beli: body.tanggal_beli || null,
            purchase_id: body.purchase_id || null,
            foto_url: body.foto_url || null,
            catatan: body.catatan ? String(body.catatan).trim() : null,
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          };

          const { ok: saveOk, data } = await sbFetch(env, '/tools', {
            method: 'POST',
            body: JSON.stringify(payload),
          });
          if (!saveOk) return err('Gagal menyimpan data alat', 500, origin);
          return respond(Array.isArray(data) ? data[0] : data, 201, origin);
        }
      }

      if (id) {
        if (method === 'GET') {
          const [{ data: toolRows }, { data: loansRows }, { data: maintsRows }] = await Promise.all([
            sbFetch(env, `/tools?id=eq.${id}&select=*`),
            sbFetch(env, `/tool_loans?tool_id=eq.${id}&order=tanggal_pinjam.desc&limit=20`),
            sbFetch(env, `/tool_maintenances?tool_id=eq.${id}&order=tanggal_servis.desc&limit=20`),
          ]);

          const tool = Array.isArray(toolRows) && toolRows.length ? toolRows[0] : null;
          if (!tool) return err('Alat tidak ditemukan', 404, origin);

          return ok({
            ...tool,
            loans: Array.isArray(loansRows) ? loansRows : [],
            maintenances: Array.isArray(maintsRows) ? maintsRows : [],
          }, origin);
        }

        if (method === 'PUT') {
          const body = await request.json();
          const patchPayload = { ...body, updated_at: new Date().toISOString() };
          delete patchPayload.id;
          delete patchPayload.created_at;

          const { ok: upOk, data } = await sbFetch(env, `/tools?id=eq.${id}`, {
            method: 'PATCH',
            body: JSON.stringify(patchPayload),
          });
          if (!upOk) return err('Gagal memperbarui alat', 500, origin);
          return ok(Array.isArray(data) ? data[0] : data, origin);
        }

        if (method === 'DELETE') {
          const { ok: delOk } = await sbFetch(env, `/tools?id=eq.${id}`, { method: 'DELETE' });
          if (!delOk) return err('Gagal menghapus alat', 500, origin);
          return ok({ ok: true }, origin);
        }
      }
    }

    // ── 2. TOOL LOANS (/tool-loans) ──
    if (root === 'tool-loans') {
      if (!id) {
        if (method === 'GET') {
          const { data: loansData } = await sbFetch(env, '/tool_loans?order=tanggal_pinjam.desc&limit=200');
          const loans = Array.isArray(loansData) ? loansData : [];
          if (!loans.length) return ok([], origin);

          // Enrich tool, employee, and order
          const toolIds = [...new Set(loans.map(l => l.tool_id).filter(Boolean))];
          const empIds = [...new Set(loans.map(l => l.employee_id).filter(Boolean))];
          const ordIds = [...new Set(loans.map(l => l.order_id).filter(Boolean))];

          let toolMap = {}, empMap = {}, ordMap = {};

          if (toolIds.length > 0) {
            const { data: tools } = await sbFetch(env, `/tools?id=in.(${toolIds.join(',')})&select=id,kode_alat,nama,kategori,lokasi_penyimpanan`);
            (Array.isArray(tools) ? tools : []).forEach(t => { toolMap[t.id] = t; });
          }

          if (empIds.length > 0) {
            const { data: emps } = await sbFetch(env, `/employees?id=in.(${empIds.join(',')})&select=id,nik,user_id`);
            const empUsers = (Array.isArray(emps) ? emps : []);
            const userIds = empUsers.map(e => e.user_id).filter(Boolean);
            let userMap = {};
            if (userIds.length > 0) {
              const { data: users } = await sbFetch(env, `/users?id=in.(${userIds.join(',')})&select=id,nama`);
              (Array.isArray(users) ? users : []).forEach(u => { userMap[u.id] = u.nama; });
            }
            empUsers.forEach(e => { empMap[e.id] = userMap[e.user_id] || e.nik || 'Karyawan'; });
          }

          if (ordIds.length > 0) {
            const { data: ords } = await sbFetch(env, `/orders?id=in.(${ordIds.join(',')})&select=id,nomor_order,customer_nama`);
            (Array.isArray(ords) ? ords : []).forEach(o => { ordMap[o.id] = o; });
          }

          const enriched = loans.map(l => ({
            ...l,
            tool: toolMap[l.tool_id] || null,
            employee_nama: empMap[l.employee_id] || '-',
            order_nomor: ordMap[l.order_id]?.nomor_order || '-',
            order_customer: ordMap[l.order_id]?.customer_nama || '-',
          }));

          return ok(enriched, origin);
        }

        if (method === 'POST') {
          // Checkout Tool
          const body = await request.json();
          const tool_id = body.tool_id;
          if (!tool_id) return err('Pilih alat yang dipinjam', 400, origin);

          const { data: toolData } = await sbFetch(env, `/tools?id=eq.${tool_id}&select=id,status,kondisi`);
          const tool = Array.isArray(toolData) ? toolData[0] : null;
          if (!tool) return err('Alat tidak ditemukan', 404, origin);
          if (tool.status === 'dipinjam') return err('Alat sedang dipinjam oleh teknisi lain', 400, origin);
          if (tool.status === 'afkir') return err('Alat sudah berstatus afkir / rusak permanen', 400, origin);

          const loanPayload = {
            tool_id,
            employee_id: body.employee_id || null,
            order_id: body.order_id || null,
            tanggal_pinjam: body.tanggal_pinjam || new Date().toISOString(),
            rencana_kembali: body.rencana_kembali || null,
            kondisi_sebelum: tool.kondisi || 'baik',
            status: 'dipinjam',
            catatan_pinjam: body.catatan_pinjam ? String(body.catatan_pinjam).trim() : null,
            created_by: user?.id || null,
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          };

          const { ok: loanOk, data: savedLoan } = await sbFetch(env, '/tool_loans', {
            method: 'POST',
            body: JSON.stringify(loanPayload),
          });
          if (!loanOk) return err('Gagal membuat log peminjaman', 500, origin);

          // Update tool status to 'dipinjam'
          await sbFetch(env, `/tools?id=eq.${tool_id}`, {
            method: 'PATCH',
            body: JSON.stringify({ status: 'dipinjam', updated_at: new Date().toISOString() }),
          });

          return respond(Array.isArray(savedLoan) ? savedLoan[0] : savedLoan, 201, origin);
        }
      }

      // Check-in / Return Tool: POST /tool-loans/:id/return
      if (id && sub === 'return' && method === 'POST') {
        const body = await request.json();
        const { data: loanData } = await sbFetch(env, `/tool_loans?id=eq.${id}&select=*`);
        const loan = Array.isArray(loanData) ? loanData[0] : null;
        if (!loan) return err('Data peminjaman tidak ditemukan', 404, origin);
        if (loan.status === 'kembali') return err('Alat sudah dikembalikan sebelumnya', 400, origin);

        const kondisi_sesudah = body.kondisi_sesudah || 'baik';
        const isLost = kondisi_sesudah === 'hilang';
        const isDamaged = ['rusak', 'perlu_servis'].includes(kondisi_sesudah);

        const patchLoan = {
          status: isLost ? 'hilang' : 'kembali',
          tanggal_kembali: new Date().toISOString(),
          kondisi_sesudah,
          catatan_kembali: body.catatan_kembali ? String(body.catatan_kembali).trim() : null,
          updated_at: new Date().toISOString(),
        };

        const { ok: upLoanOk, data: updatedLoan } = await sbFetch(env, `/tool_loans?id=eq.${id}`, {
          method: 'PATCH',
          body: JSON.stringify(patchLoan),
        });
        if (!upLoanOk) return err('Gagal memproses pengembalian', 500, origin);

        // Update tool status and condition
        let newToolStatus = 'tersedia';
        if (isLost) newToolStatus = 'afkir';
        else if (isDamaged) newToolStatus = 'dalam_perawatan';

        await sbFetch(env, `/tools?id=eq.${loan.tool_id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            status: newToolStatus,
            kondisi: kondisi_sesudah,
            updated_at: new Date().toISOString(),
          }),
        });

        return ok(Array.isArray(updatedLoan) ? updatedLoan[0] : updatedLoan, origin);
      }
    }

    // ── 3. TOOL MAINTENANCES (/tool-maintenances) ──
    if (root === 'tool-maintenances') {
      if (method === 'GET') {
        const url = new URL(request.url);
        const toolIdFilter = url.searchParams.get('tool_id');
        let query = '/tool_maintenances?order=tanggal_servis.desc&limit=200';
        if (toolIdFilter) query = `/tool_maintenances?tool_id=eq.${toolIdFilter}&order=tanggal_servis.desc&limit=100`;

        const { data: maintsData } = await sbFetch(env, query);
        const maints = Array.isArray(maintsData) ? maintsData : [];
        if (!maints.length) return ok([], origin);

        const toolIds = [...new Set(maints.map(m => m.tool_id).filter(Boolean))];
        let toolMap = {};
        if (toolIds.length > 0) {
          const { data: tools } = await sbFetch(env, `/tools?id=in.(${toolIds.join(',')})&select=id,kode_alat,nama,kategori`);
          (Array.isArray(tools) ? tools : []).forEach(t => { toolMap[t.id] = t; });
        }

        const enriched = maints.map(m => ({
          ...m,
          tool: toolMap[m.tool_id] || null,
        }));
        return ok(enriched, origin);
      }

      if (method === 'POST') {
        const body = await request.json();
        const tool_id = body.tool_id;
        const deskripsi = String(body.deskripsi || '').trim();
        if (!tool_id) return err('Pilih alat/mesin yang dirawat', 400, origin);
        if (!deskripsi) return err('Deskripsi servis/perawatan wajib diisi', 400, origin);

        const payload = {
          tool_id,
          tanggal_servis: body.tanggal_servis || new Date().toISOString().slice(0, 10),
          jenis: body.jenis || 'rutin',
          deskripsi,
          biaya: Number(body.biaya) || 0,
          teknisi_vendor: body.teknisi_vendor ? String(body.teknisi_vendor).trim() : null,
          catatan: body.catatan ? String(body.catatan).trim() : null,
          created_at: new Date().toISOString(),
        };

        const { ok: saveOk, data } = await sbFetch(env, '/tool_maintenances', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        if (!saveOk) return err('Gagal mencatat riwayat perawatan', 500, origin);

        // Jika jenis perbaikan selesai, update status alat kembali ke 'tersedia' dan kondisi 'baik'
        if (body.update_tool_kondisi) {
          await sbFetch(env, `/tools?id=eq.${tool_id}`, {
            method: 'PATCH',
            body: JSON.stringify({
              status: 'tersedia',
              kondisi: 'baik',
              updated_at: new Date().toISOString(),
            }),
          });
        }

        return respond(Array.isArray(data) ? data[0] : data, 201, origin);
      }
    }

    return err('Endpoint tidak ditemukan', 404, origin);
  };
}
