          // ── IMPORT / EXPORT ──
          const EXPORT_COLS = [
            'nama',
            'supplier',
            'jenis',
            'harga_beli',
            'unit',
            'vol_1',
            'unit_1',
            'vol_2',
            'unit_2',
          ];
          const EXPORT_HEADERS = [
            'Nama Bahan',
            'Supplier',
            'Jenis',
            'Harga Beli',
            'Unit',
            'Vol Konversi 1',
            'Unit Konversi 1',
            'Vol Konversi 2',
            'Unit Konversi 2',
          ];

          function exportCSV() {
            const rows = [EXPORT_HEADERS.join(',')];
            M.forEach((m) => {
              rows.push(
                EXPORT_COLS.map((k) => {
                  const v =
                    k === 'nama'
                      ? m.n
                      : k === 'supplier'
                        ? m.s
                        : k === 'jenis'
                          ? m.j
                          : k === 'harga_beli'
                            ? m.h
                            : k === 'unit'
                              ? m.u
                              : k === 'vol_1'
                                ? m.v1
                                : k === 'unit_1'
                                  ? m.u1
                                  : k === 'vol_2'
                                    ? m.v2
                                    : k === 'unit_2'
                                      ? m.u2
                                      : '';
                  const str = v == null ? '' : String(v);
                  return str.includes(',') || str.includes('"')
                    ? `"${str.replace(/"/g, '""')}"`
                    : str;
                }).join(','),
              );
            });
            const blob = new Blob([rows.join('\n')], {
              type: 'text/csv;charset=utf-8;',
            });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `materials_${new Date().toISOString().slice(0, 10)}.csv`;
            a.click();
            URL.revokeObjectURL(url);
            toast('Export CSV berhasil');
          }

          async function exportExcel() {
            await AppModuleLoader.ensureLib(APP_CDN_LIBS.XLSX);
            const data = [EXPORT_HEADERS];
            M.forEach((m) => {
              data.push([m.n, m.s, m.j, m.h, m.u, m.v1, m.u1, m.v2, m.u2]);
            });
            const ws = XLSX.utils.aoa_to_sheet(data);
            // Auto column width
            ws['!cols'] = EXPORT_HEADERS.map((h, i) => ({
              wch: Math.max(h.length, i === 0 ? 40 : 16),
            }));
            const wb = XLSX.utils.book_new();
            XLSX.utils.book_append_sheet(wb, ws, 'Materials');
            XLSX.writeFile(
              wb,
              `materials_${new Date().toISOString().slice(0, 10)}.xlsx`,
            );
            toast('Export Excel berhasil');
          }

          async function importFile(input) {
            const file = input.files[0];
            if (!file) return;
            const statusEl = document.getElementById('import-status');
            statusEl.innerHTML =
              '<span style="color:var(--text2)">Memproses file...</span>';

            try {
              const buf = await file.arrayBuffer();
              let rows = [];

              if (file.name.endsWith('.csv')) {
                const text = new TextDecoder().decode(buf);
                const lines = text.split('\n').filter((l) => l.trim());
                const headers = lines[0]
                  .split(',')
                  .map((h) =>
                    h.trim().replace(/"/g, '').toLowerCase().replace(/ /g, '_'),
                  );
                rows = lines.slice(1).map((line) => {
                  const vals =
                    line.match(/(".*?"|[^,]+|(?<=,)(?=,)|(?<=,)$|^(?=,))/g) || [];
                  const obj = {};
                  headers.forEach((h, i) => {
                    obj[h] = (vals[i] || '').replace(/^"|"$/g, '').trim();
                  });
                  if (obj['nama_bahan'] !== undefined)
                    obj['nama'] = obj['nama_bahan'];
                  if (obj['vol_konversi_1'] !== undefined)
                    obj['vol_1'] = obj['vol_konversi_1'];
                  if (obj['unit_konversi_1'] !== undefined)
                    obj['unit_1'] = obj['unit_konversi_1'];
                  if (obj['vol_konversi_2'] !== undefined)
                    obj['vol_2'] = obj['vol_konversi_2'];
                  if (obj['unit_konversi_2'] !== undefined)
                    obj['unit_2'] = obj['unit_konversi_2'];
                  return obj;
                });
              } else {
                await AppModuleLoader.ensureLib(APP_CDN_LIBS.XLSX);
                const wb = XLSX.read(buf, { type: 'array' });
                const ws = wb.Sheets[wb.SheetNames[0]];
                const raw = XLSX.utils.sheet_to_json(ws, { defval: null });
                rows = raw.map((r) => {
                  const norm = {};
                  Object.keys(r).forEach((k) => {
                    norm[k.toLowerCase().replace(/ /g, '_')] = r[k];
                  });
                  if (norm['nama_bahan'] !== undefined)
                    norm['nama'] = norm['nama_bahan'];
                  if (norm['vol_konversi_1'] !== undefined)
                    norm['vol_1'] = norm['vol_konversi_1'];
                  if (norm['unit_konversi_1'] !== undefined)
                    norm['unit_1'] = norm['unit_konversi_1'];
                  if (norm['vol_konversi_2'] !== undefined)
                    norm['vol_2'] = norm['vol_konversi_2'];
                  if (norm['unit_konversi_2'] !== undefined)
                    norm['unit_2'] = norm['unit_konversi_2'];
                  return norm;
                });
              }

              // Validasi
              const valid = [],
                invalidRows = [];
              rows.forEach((r, i) => {
                const nama = (r.nama || r['nama_bahan'] || '').toString().trim();
                const unit = (r.unit || '').toString().trim();
                if (!nama || !unit) {
                  invalidRows.push({ row: i + 2, reason: 'nama/unit kosong' });
                  return;
                }
                // Validasi pasangan konversi
                const v1 =
                  r.vol_1 != null && r.vol_1 !== '' ? parseFloat(r.vol_1) : null;
                const u1 =
                  (r.unit_1 || r['unit_konversi_1'] || '').toString().trim() ||
                  null;
                const v2 =
                  r.vol_2 != null && r.vol_2 !== '' ? parseFloat(r.vol_2) : null;
                const u2 =
                  (r.unit_2 || r['unit_konversi_2'] || '').toString().trim() ||
                  null;
                if ((v1 != null && !u1) || (u1 && v1 == null)) {
                  invalidRows.push({
                    row: i + 2,
                    reason: 'konversi 1 tidak lengkap',
                  });
                  return;
                }
                if ((v2 != null && !u2) || (u2 && v2 == null)) {
                  invalidRows.push({
                    row: i + 2,
                    reason: 'konversi 2 tidak lengkap',
                  });
                  return;
                }
                valid.push({
                  nama,
                  supplier: (r.supplier || '').toString().trim() || null,
                  jenis: (r.jenis || '').toString().trim() || null,
                  harga_beli:
                    r.harga_beli != null && r.harga_beli !== ''
                      ? parseFloat(r.harga_beli) || null
                      : null,
                  unit,
                  vol_1: v1,
                  unit_1: u1,
                  vol_2: v2,
                  unit_2: u2,
                });
              });

              if (!valid.length) {
                statusEl.innerHTML = `<span style="color:var(--accent2)">Tidak ada data valid. ${invalidRows.length} baris bermasalah.</span>`;
                input.value = '';
                return;
              }

              statusEl.innerHTML = `<span style="color:var(--text2)">Mengimpor ${valid.length} baris...</span>`;

              // Upsert: cek nama di M, kalau ada → PUT, kalau baru → POST
              let inserted = 0,
                updated = 0,
                failed = 0;
              for (const item of valid) {
                try {
                  const existing = M.find(
                    (m) => m.n.trim().toLowerCase() === item.nama.toLowerCase(),
                  );
                  if (existing) {
                    // UPDATE
                    const saved = await api(
                      'PUT',
                      `/materials/${existing.id}`,
                      item,
                    );
                    const idx = M.indexOf(existing);
                    M[idx] = {
                      id: existing.id,
                      n: saved.nama,
                      s: existing.s, // supplier dikelola di material_suppliers — jangan clobber saat update
                      j: saved.jenis,
                      h: saved.harga_beli,
                      u: saved.unit,
                      v1: saved.vol_1,
                      u1: saved.unit_1,
                      v2: saved.vol_2,
                      u2: saved.unit_2,
                    };
                    updated++;
                  } else {
                    // INSERT
                    const saved = await api('POST', '/materials', item);
                    // Supplier di kolom `materials.supplier` sudah deprecated (GET /materials
                    // menurunkan dari material_suppliers). Kalau baris impor punya nama supplier
                    // yang cocok, buat baris default material_suppliers supaya supplier tetap muncul.
                    let importedSupNama = null;
                    const supMatch = item.supplier
                      ? (S || []).find((s) => (s.n || '').trim().toLowerCase() === item.supplier.trim().toLowerCase())
                      : null;
                    if (supMatch && item.harga_beli != null) {
                      try {
                        await api('POST', `/materials/${saved.id}/suppliers`, {
                          supplier_id: supMatch.id, harga: item.harga_beli, is_default: true,
                        });
                        importedSupNama = supMatch.n;
                      } catch { /* supplier opsional — abaikan kalau gagal */ }
                    }
                    M.push({
                      id: saved.id,
                      n: saved.nama,
                      s: importedSupNama,
                      j: saved.jenis,
                      h: saved.harga_beli,
                      u: saved.unit,
                      v1: saved.vol_1,
                      u1: saved.unit_1,
                      v2: saved.vol_2,
                      u2: saved.unit_2,
                    });
                    inserted++;
                  }
                } catch {
                  failed++;
                }
              }

              let msg = `✓ ${inserted} ditambahkan, ${updated} diupdate`;
              if (failed) msg += `, ${failed} gagal`;
              if (invalidRows.length)
                msg += ` · ${invalidRows.length} baris dilewati (${invalidRows
                  .slice(0, 3)
                  .map((r) => `baris ${r.row}: ${r.reason}`)
                  .join(', ')}${invalidRows.length > 3 ? '...' : ''})`;

              statusEl.innerHTML = `<span style="color:var(--success)">${msg}</span>`;
              document.getElementById('export-count').textContent = M.length;
              document.getElementById('info-mat').textContent = M.length;
              input.value = '';
              toast(`Import selesai: ${inserted} baru, ${updated} update`);
            } catch (e) {
              statusEl.innerHTML = `<span style="color:var(--accent2)">Error: ${e.message}</span>`;
              input.value = '';
            }
          }
