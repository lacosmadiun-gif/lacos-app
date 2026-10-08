          // ── LANGGANAN (Keuangan → tab Langganan) ─────────────────────────────
          // Pengeluaran berulang: Google Drive, ChatGPT, Claude, CapCut, dsb.
          // Worker: worker/modules/subscriptions-handler.js. Tagihan dibentuk saat
          // jatuh tempo (cron + saat halaman ini dibuka) dan baru dijurnal ketika
          // dibayar dengan nominal yang benar-benar terpotong — langganan berdolar
          // tidak pernah sama rupiahnya dua bulan berturut-turut.

          let LANGGANAN = null;            // { hari_ini, subscriptions, charges, ringkasan }
          let _lgEditId = null;            // id langganan yang sedang diubah (null = tambah)
          let _lgBayar = null;             // { subId, chargeId }

          const LG_COA_DEFAULT = '5-3013';
          const _LG_BULAN = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

          function _lgPeriode(ds) {
            const [y, m] = String(ds || '').split('-').map(Number);
            return y && m ? `${_LG_BULAN[m - 1]} ${y}` : '—';
          }
          function _lgTgl(ds) {
            if (!ds) return '—';
            return new Date(`${ds}T12:00:00`).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' });
          }
          function _lgSelisihHari(dari, sampai) {
            return Math.round((Date.parse(`${sampai}T00:00:00Z`) - Date.parse(`${dari}T00:00:00Z`)) / 86400000);
          }
          function _lgSub(id) {
            return (LANGGANAN?.subscriptions || []).find(s => s.id === id) || null;
          }
          function _lgAkunNama(id) {
            return (ACCOUNTS || []).find(a => a.id === id)?.nama || null;
          }
          function _lgHarga(s) {
            if (s?.mata_uang === 'USD' && s.harga_valas) return `USD ${Number(s.harga_valas).toLocaleString('id-ID')}`;
            return null;
          }
          // Pembayaran terakhir — dipakai sebagai nominal awal di modal bayar karena
          // lebih dekat ke kenyataan daripada perkiraan.
          // Label opsi di-escape (nama akun/COA diketik pengguna), lalu csSetVal
          // menyetel ulang teks pilihan dari elemennya supaya entitas tidak tampil
          // mentah ("&amp;") di tombol pilihan.
          function _lgSetOptions(id, options, val) {
            csSetOptions(id, options, val);
            if (val) csSetVal(id, val);
          }
          function _lgTerakhirBayar(subId) {
            return (LANGGANAN?.charges || [])
              .filter(c => c.subscription_id === subId && c.status === 'paid')
              .sort((a, b) => String(b.tanggal_bayar).localeCompare(String(a.tanggal_bayar)))[0] || null;
          }

          async function loadLangganan() {
            const root = document.getElementById('lg-root');
            if (!root) return;
            try {
              const [data] = await Promise.all([
                api('GET', '/subscriptions'),
                ACCOUNTS.length ? Promise.resolve() : loadAkun(),
              ]);
              LANGGANAN = data || { subscriptions: [], charges: [], ringkasan: {} };
              rLangganan();
            } catch {
              root.innerHTML = '<div class="empty-sm">Gagal memuat langganan. Coba buka tab ini lagi.</div>';
            }
          }

          function rLangganan() {
            const root = document.getElementById('lg-root');
            if (!root || !LANGGANAN) return;
            const { hari_ini: hariIni, subscriptions: subs = [], charges = [], ringkasan: r = {} } = LANGGANAN;
            const bulanIni = String(hariIni || '').slice(0, 7);
            const dibayarBulanIni = charges.filter(c => c.status === 'paid' && String(c.tanggal_bayar || '').startsWith(bulanIni));
            const pending = charges
              .filter(c => c.status === 'pending')
              .sort((a, b) => String(a.jatuh_tempo).localeCompare(String(b.jatuh_tempo)));

            const summary = `
              <div class="lg-summary">
                <div class="keu-chip">
                  <div class="keu-chip-label">Biaya Langganan / Bulan</div>
                  <div class="keu-chip-val">${idr(r.per_bulan || 0)}</div>
                  <div class="keu-chip-sub">${r.aktif || 0} langganan aktif · tahunan dibagi 12</div>
                </div>
                <div class="keu-chip">
                  <div class="keu-chip-label">Menunggu Dibayar</div>
                  <div class="keu-chip-val">${pending.length}</div>
                  <div class="keu-chip-sub">${pending.length ? `± ${idr(r.menunggu_nominal || 0)}` : 'semua tagihan beres'}</div>
                </div>
                <div class="keu-chip">
                  <div class="keu-chip-label">Dibayar Bulan Ini</div>
                  <div class="keu-chip-val">${idr(dibayarBulanIni.reduce((t, c) => t + (Number(c.nominal) || 0), 0))}</div>
                  <div class="keu-chip-sub">${dibayarBulanIni.length} pembayaran · ${_lgPeriode(hariIni)}</div>
                </div>
              </div>`;

            const pendingCard = pending.length ? `
              <div class="card lg-card">
                <div class="lg-card-hd">
                  <div class="ctitle">Tagihan menunggu konfirmasi</div>
                  <div class="csub">Isi nominal yang benar-benar terpotong di rekening — baru saat itu tercatat sebagai beban.</div>
                </div>
                ${pending.map(c => {
                  const s = _lgSub(c.subscription_id) || {};
                  const telat = _lgSelisihHari(c.jatuh_tempo, hariIni);
                  const status = telat > 0
                    ? `<span class="lg-telat">terlambat ${telat} hari</span>`
                    : 'jatuh tempo hari ini';
                  const harga = _lgHarga(s);
                  return `
                  <div class="lg-row">
                    <div class="lg-row-main">
                      <div class="lg-row-nama">${esc(s.nama || 'Langganan')} <span class="lg-tag lg-tag--tunggu">${_lgPeriode(c.jatuh_tempo)}</span></div>
                      <div class="lg-row-meta">Jatuh tempo ${_lgTgl(c.jatuh_tempo)} · ${status}</div>
                    </div>
                    <div class="lg-row-amt">± ${idr(s.nominal || 0)}${harga ? `<small>${esc(harga)}</small>` : ''}</div>
                    <div class="lg-row-act">
                      <button class="btn btn-ghost btn-sm" onclick="lewatiTagihanLangganan('${c.id}')">Lewati</button>
                      <button class="btn btn-acc btn-sm" onclick="openBayarLangganan('${c.subscription_id}','${c.id}')">Bayar</button>
                    </div>
                  </div>`;
                }).join('')}
              </div>` : '';

            const daftar = subs.length ? subs.map(s => {
              const terakhir = _lgTerakhirBayar(s.id);
              const harga = _lgHarga(s);
              const akun = _lgAkunNama(s.account_id);
              const meta = [
                s.aktif ? `Berikutnya ${_lgTgl(s.next_due)}` : 'Nonaktif — tidak ada tagihan baru',
                akun ? `dari ${esc(akun)}` : null,
                s.coa_kode && s.coa_kode !== LG_COA_DEFAULT ? `akun ${esc(s.coa_kode)}` : null,
                s.catatan ? esc(s.catatan) : null,
              ].filter(Boolean).join(' · ');
              const sub = terakhir
                ? `terakhir ${idr(terakhir.nominal)} · ${_lgTgl(terakhir.tanggal_bayar)}`
                : (harga || 'belum pernah dibayar');
              return `
                <div class="lg-row${s.aktif ? '' : ' is-off'}">
                  <div class="lg-row-main">
                    <div class="lg-row-nama">${esc(s.nama)} <span class="lg-tag">${s.siklus === 'yearly' ? 'Tahunan' : 'Bulanan'}</span>${s.aktif ? '' : ' <span class="lg-tag">Nonaktif</span>'}</div>
                    <div class="lg-row-meta">${meta}</div>
                  </div>
                  <div class="lg-row-amt">± ${idr(s.nominal)}<small>${esc(sub)}</small></div>
                  <div class="lg-row-act">
                    <button class="btn btn-ghost btn-sm" onclick="openRiwayatLangganan('${s.id}')">Riwayat</button>
                    <button class="btn btn-ghost btn-sm" onclick="openLanggananForm('${s.id}')">Ubah</button>
                    <button class="btn btn-ghost btn-sm" onclick="openBayarLangganan('${s.id}')">Catat bayar</button>
                  </div>
                </div>`;
            }).join('') : `
                <div class="empty">
                  <div class="empty-title">Belum ada langganan</div>
                  <div class="empty-sub">Catat Google Drive, ChatGPT, Claude, dan langganan lain sekali saja. Tagihannya muncul di sini tiap jatuh tempo, dan Anda diingatkan lewat notifikasi.</div>
                  <div class="empty-act"><button class="btn btn-acc" onclick="openLanggananForm()">+ Langganan</button></div>
                </div>`;

            root.innerHTML = `${summary}${pendingCard}
              <div class="card lg-card">
                <div class="lg-card-hd">
                  <div class="ctitle">Daftar langganan</div>
                  <div class="csub">Dicatat ke akun 5-3013 Biaya Langganan Software, kecuali diubah per langganan.</div>
                </div>
                ${daftar}
              </div>`;
          }

          // ── Tambah / ubah ──────────────────────────────────────────────────
          function _lgToggleValas() {
            const usd = csVal('lg-mata-uang') === 'USD';
            document.getElementById('lg-valas-fld').hidden = !usd;
            document.getElementById('lg-nominal-help').textContent = usd
              ? 'Perkiraan dalam rupiah. Rupiah sebenarnya (ikut kurs + biaya kartu) diisi saat tagihan dibayar.'
              : 'Nominal sebenarnya diisi saat tagihan dibayar.';
          }

          async function openLanggananForm(id = null) {
            await Promise.all([ACCOUNTS.length ? Promise.resolve() : loadAkun(), loadCoaTree()]);
            const s = id ? _lgSub(id) : null;
            _lgEditId = s ? s.id : null;
            document.getElementById('lg-form-title').textContent = s ? `Ubah ${s.nama}` : 'Tambah Langganan';
            document.getElementById('lg-nama').value = s?.nama || '';
            document.getElementById('lg-harga-valas').value = s?.harga_valas ?? '';
            document.getElementById('lg-nominal').value = s?.nominal != null ? Math.round(s.nominal) : '';
            document.getElementById('lg-catatan').value = s?.catatan || '';
            dpSetVal('lg-next-due', s?.next_due || LANGGANAN?.hari_ini || new Date().toISOString().slice(0, 10));
            csSetOptions('lg-siklus', [{ val: 'monthly', label: 'Bulanan' }, { val: 'yearly', label: 'Tahunan' }], s?.siklus || 'monthly');
            csSetOptions('lg-mata-uang', [{ val: 'IDR', label: 'Rupiah' }, { val: 'USD', label: 'Dolar AS (USD)' }], s?.mata_uang || 'IDR');
            CSEL_ONCHANGE['lg-mata-uang'] = () => _lgToggleValas();
            _lgSetOptions('lg-account', [
              { val: '', label: '— Pilih saat bayar —' },
              ...ACCOUNTS.map(a => ({ val: a.id, label: esc(`${a.nama} (${a.tipe})`) })),
            ], s?.account_id || '');
            const coas = COA_EXPENSE.length ? COA_EXPENSE : [{ kode: LG_COA_DEFAULT, nama: 'Biaya Langganan Software' }];
            _lgSetOptions('lg-coa', coas.map(c => ({ val: c.kode, label: esc(`${c.kode} — ${c.nama}`) })), s?.coa_kode || LG_COA_DEFAULT);
            document.getElementById('lg-aktif').checked = s ? !!s.aktif : true;
            document.getElementById('lg-aktif-fld').hidden = !s;
            document.getElementById('lg-hapus-btn').hidden = !s;
            _lgToggleValas();
            oModal('mo-langganan');
            setTimeout(() => document.getElementById('lg-nama')?.focus(), 50);
          }

          async function saveLangganan() {
            const nama = document.getElementById('lg-nama').value.trim();
            const nominal = parseFloat(document.getElementById('lg-nominal').value) || 0;
            const nextDue = dpVal('lg-next-due');
            if (!nama) { toast('Nama langganan wajib diisi', 'error'); return; }
            if (!nextDue) { toast('Pilih tanggal tagihan berikutnya', 'error'); return; }
            if (nominal <= 0) { toast('Perkiraan nominal harus diisi', 'error'); return; }
            const mataUang = csVal('lg-mata-uang') || 'IDR';
            const body = {
              nama,
              siklus: csVal('lg-siklus') || 'monthly',
              next_due: nextDue,
              nominal,
              mata_uang: mataUang,
              harga_valas: mataUang === 'USD' ? (parseFloat(document.getElementById('lg-harga-valas').value) || null) : null,
              account_id: csVal('lg-account') || null,
              coa_kode: csVal('lg-coa') || LG_COA_DEFAULT,
              catatan: document.getElementById('lg-catatan').value.trim() || null,
            };
            if (_lgEditId) body.aktif = document.getElementById('lg-aktif').checked;
            try {
              if (_lgEditId) await api('PUT', `/subscriptions/${_lgEditId}`, body);
              else await api('POST', '/subscriptions', body);
            } catch { return; } // api() sudah menampilkan pesannya
            cModal('mo-langganan');
            toast(_lgEditId ? 'Langganan diperbarui' : 'Langganan ditambahkan');
            await loadLangganan();
          }

          function hapusLangganan() {
            const s = _lgSub(_lgEditId);
            if (!s) return;
            showConfirm('Hapus langganan?', `${s.nama} dan tagihannya yang belum dibayar akan dihapus. Langganan yang sudah pernah dibayar tidak bisa dihapus — nonaktifkan saja.`, async () => {
              try { await api('DELETE', `/subscriptions/${s.id}`); } catch { return; }
              cModal('mo-langganan');
              toast('Langganan dihapus');
              await loadLangganan();
            });
          }

          // ── Bayar ──────────────────────────────────────────────────────────
          async function openBayarLangganan(subId, chargeId = null) {
            if (!ACCOUNTS.length) await loadAkun();
            const s = _lgSub(subId);
            if (!s) return;
            const charge = chargeId ? (LANGGANAN.charges || []).find(c => c.id === chargeId) : null;
            _lgBayar = { subId, chargeId: charge ? charge.id : null };
            const terakhir = _lgTerakhirBayar(subId);
            const harga = _lgHarga(s);

            document.getElementById('lgb-title').textContent = charge ? `Bayar ${s.nama}` : `Catat Bayar ${s.nama}`;
            const info = [
              charge
                ? `Tagihan <b>${_lgPeriode(charge.jatuh_tempo)}</b>, jatuh tempo ${_lgTgl(charge.jatuh_tempo)}.`
                : 'Pembayaran di luar jadwal — mis. bulan lalu yang belum tercatat. Tagihannya dibuat dengan tanggal bayar.',
              harga ? `Ditagih ${esc(harga)}: isi rupiah yang terpotong di mutasi rekening.` : null,
              terakhir ? `Terakhir dibayar ${idr(terakhir.nominal)} pada ${_lgTgl(terakhir.tanggal_bayar)}.` : null,
            ].filter(Boolean).join(' ');
            document.getElementById('lgb-info').innerHTML = info;
            document.getElementById('lgb-nominal').value = Math.round(Number(terakhir?.nominal || s.nominal) || 0) || '';
            document.getElementById('lgb-catatan').value = '';
            dpSetVal('lgb-tanggal', LANGGANAN?.hari_ini || new Date().toISOString().slice(0, 10));
            _lgSetOptions('lgb-account', [
              { val: '', label: '— Pilih akun —' },
              ...ACCOUNTS.map(a => ({ val: a.id, label: esc(`${a.nama} (${a.tipe})`) })),
            ], s.account_id || terakhir?.account_id || '');
            oModal('mo-langganan-bayar');
            setTimeout(() => document.getElementById('lgb-nominal')?.select(), 50);
          }

          async function saveBayarLangganan() {
            if (!_lgBayar) return;
            const nominal = parseFloat(document.getElementById('lgb-nominal').value) || 0;
            const tanggal = dpVal('lgb-tanggal');
            const accountId = csVal('lgb-account');
            if (nominal <= 0) { toast('Isi nominal yang terpotong', 'error'); return; }
            if (!tanggal) { toast('Pilih tanggal bayar', 'error'); return; }
            if (!accountId) { toast('Pilih akun yang dipakai membayar', 'error'); return; }
            const btn = document.getElementById('lgb-simpan');
            btn.disabled = true;
            try {
              await api('POST', `/subscriptions/${_lgBayar.subId}/pay`, {
                charge_id: _lgBayar.chargeId,
                nominal,
                tanggal,
                account_id: accountId,
                catatan: document.getElementById('lgb-catatan').value.trim() || null,
              });
            } catch { return; } finally { btn.disabled = false; }
            cModal('mo-langganan-bayar');
            toast('Pembayaran dicatat & dijurnal');
            _lgBayar = null;
            await loadLangganan();
            if (document.getElementById('mo-langganan-riwayat')?.classList.contains('on')) rRiwayatLangganan();
          }

          function lewatiTagihanLangganan(chargeId) {
            const c = (LANGGANAN?.charges || []).find(x => x.id === chargeId);
            const s = c ? _lgSub(c.subscription_id) : null;
            showConfirm('Lewati tagihan?', `${s?.nama || 'Tagihan'} ${_lgPeriode(c?.jatuh_tempo)} ditandai tidak perlu dibayar (mis. sedang jeda, atau sudah tercatat lewat Catat Pengeluaran). Bisa dikembalikan dari Riwayat.`, async () => {
              try { await api('POST', `/subscription-charges/${chargeId}/skip`); } catch { return; }
              toast('Tagihan dilewati');
              await loadLangganan();
              if (document.getElementById('mo-langganan-riwayat')?.classList.contains('on')) rRiwayatLangganan();
            }, 'Lewati');
          }

          // ── Riwayat ────────────────────────────────────────────────────────
          let _lgRiwayatId = null;

          function openRiwayatLangganan(subId) {
            _lgRiwayatId = subId;
            rRiwayatLangganan();
            oModal('mo-langganan-riwayat');
          }

          function rRiwayatLangganan() {
            const s = _lgSub(_lgRiwayatId);
            const body = document.getElementById('lgr-body');
            if (!s || !body) return;
            document.getElementById('lgr-title').textContent = `Riwayat ${s.nama}`;
            const list = (LANGGANAN.charges || [])
              .filter(c => c.subscription_id === s.id)
              .sort((a, b) => String(b.jatuh_tempo).localeCompare(String(a.jatuh_tempo)));
            if (!list.length) {
              body.innerHTML = `<div class="empty-sm">Belum ada tagihan. Tagihan pertama muncul ${_lgTgl(s.next_due)}.</div>`;
              return;
            }
            const STATUS = {
              paid: '<span class="lg-tag lg-tag--lunas">Lunas</span>',
              pending: '<span class="lg-tag lg-tag--tunggu">Menunggu</span>',
              skipped: '<span class="lg-tag">Dilewati</span>',
            };
            body.innerHTML = list.map(c => {
              const akun = _lgAkunNama(c.account_id);
              const meta = c.status === 'paid'
                ? [`Dibayar ${_lgTgl(c.tanggal_bayar)}`, akun ? `dari ${esc(akun)}` : null, c.catatan ? esc(c.catatan) : null]
                : [`Jatuh tempo ${_lgTgl(c.jatuh_tempo)}`];
              const aksi = c.status === 'pending'
                ? `<button class="btn btn-ghost btn-sm" onclick="lewatiTagihanLangganan('${c.id}')">Lewati</button>
                   <button class="btn btn-acc btn-sm" onclick="openBayarLangganan('${s.id}','${c.id}')">Bayar</button>`
                : `<button class="btn btn-ghost btn-sm" onclick="resetTagihanLangganan('${c.id}')">${c.status === 'paid' ? 'Batalkan bayar' : 'Kembalikan'}</button>`;
              return `
                <div class="lg-hist-row">
                  <div class="lg-row-main">
                    <div class="lg-row-nama">${_lgPeriode(c.jatuh_tempo)} ${STATUS[c.status] || ''}</div>
                    <div class="lg-row-meta">${meta.filter(Boolean).join(' · ')}</div>
                  </div>
                  <div class="lg-row-amt">${c.status === 'paid' ? idr(c.nominal) : '—'}</div>
                  <div class="lg-hist-act">${aksi}</div>
                </div>`;
            }).join('');
          }

          function resetTagihanLangganan(chargeId) {
            const c = (LANGGANAN?.charges || []).find(x => x.id === chargeId);
            if (!c) return;
            const paid = c.status === 'paid';
            showConfirm(
              paid ? 'Batalkan pembayaran?' : 'Kembalikan tagihan?',
              paid
                ? `Jurnal pembayaran ${idr(c.nominal)} (${_lgTgl(c.tanggal_bayar)}) dihapus dan tagihan ${_lgPeriode(c.jatuh_tempo)} kembali menunggu dibayar.`
                : `Tagihan ${_lgPeriode(c.jatuh_tempo)} kembali menunggu dibayar.`,
              async () => {
                try { await api('POST', `/subscription-charges/${chargeId}/reset`); } catch { return; }
                toast(paid ? 'Pembayaran dibatalkan' : 'Tagihan dikembalikan');
                await loadLangganan();
                rRiwayatLangganan();
              },
              paid ? 'Batalkan bayar' : 'Kembalikan',
            );
          }
