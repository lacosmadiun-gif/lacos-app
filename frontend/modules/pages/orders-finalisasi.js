          // ══════════════════════════════════════════════════════════════
          // SHEET SELESAIKAN — tahap Finalisasi dalam satu langkah
          // ══════════════════════════════════════════════════════════════
          // Klik Finalisasi dulu bertahap (siap diserahkan → diambil → tutup order) dan
          // selalu beruntun dalam 2 menit oleh CS (data Agt–Okt 2026). Sekarang: pilih cara
          // serah → SATU PUT { status: 'done', cara_serah } — Worker mencatatnya di riwayat
          // (worker/modules/workflow.js). Yang belum terpasang bisa dijadwalkan dulu
          // (installation_scheduled → produksi diberi tahu).
          //
          // Sisa tagihan hanya untuk pemegang izin penjualan dan TIDAK memblokir: order yang
          // belum lunas tetap boleh selesai (piutangnya diakui saat selesai).

          let _finOrder = null;         // salinan order yang sedang dibuka
          let _finTagihan = null;       // undefined = dimuat · null = tidak ditampilkan · { sisa } · { gagal }
          let _finJadwal = false;       // form jadwal pasang terbuka
          let _finGen = 0;              // pemuatan tagihan dari sheet yang sudah ditutup/diganti dibuang
          const _finBusy = new Set();   // order yang PUT-nya sedang berjalan — satu PUT per order

          const _FIN_IKON = {
            diambil: '<path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z"/><path d="M3 6h18"/><path d="M16 10a4 4 0 0 1-8 0"/>',
            dipasang: '<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/>',
          };
          const _FIN_SUB = {
            diambil: 'Barang sudah dibawa pelanggan',
            dipasang: 'Pemasangan di lokasi sudah beres',
          };

          async function bukaFinalisasi(orderId) {
            const modalOn = document.getElementById('mo-ord')?.classList.contains('on');
            const dariModal = !!(modalOn && _oj?.id === orderId);
            const o = (dariModal ? _oj : null)
              || TIMELINE_ORDERS.find(x => x.id === orderId)
              || ORDERS.find(x => x.id === orderId)
              || _ordRows.find(x => x.id === orderId);
            if (!o) { toast('Order tidak ditemukan', 'error'); return; }
            _finOrder = { ...o };
            _finJadwal = false;
            const gen = ++_finGen;
            const bolehTagihan = hasPermission('penjualan');
            _finTagihan = bolehTagihan ? undefined : null;
            _finRender();
            oModal('mo-finalisasi');
            if (!bolehTagihan) return;
            try {
              const ppnRate = await (window.getGlobalPpnRate ? window.getGlobalPpnRate() : Promise.resolve(0.12));
              let items = dariModal ? _ojItems : null;
              let pays = dariModal ? _ojPays : null;
              if (!dariModal) {
                [items, pays] = await Promise.all([
                  api('GET', `/orders/${orderId}/items`),
                  api('GET', `/orders/${orderId}/payments`),
                ]);
              }
              if (gen !== _finGen) return;
              const t = window.AppWorkflow.hitungTagihan({
                order: o, items, pays, ppnRate, discMode: dariModal ? _ordDiscMode : undefined,
              });
              _finTagihan = { sisa: t.sisa };
            } catch {
              if (gen !== _finGen) return;
              _finTagihan = { gagal: true };
            }
            _finRender();
          }

          function tutupFinalisasi() {
            _finGen++;
            cModal('mo-finalisasi');
          }

          function _finTagihanHtml() {
            const t = _finTagihan;
            if (t === null) return '';
            if (t === undefined) return '<div class="fin-tagihan is-muat">Memeriksa sisa tagihan…</div>';
            if (t.gagal) return '<div class="fin-tagihan">Sisa tagihan tidak bisa diperiksa — cek di modal order.</div>';
            if (t.sisa <= 0) {
              return '<div class="fin-tagihan is-lunas"><div class="fin-tagihan-baris"><span>Tagihan</span><b>Lunas</b></div></div>';
            }
            return `<div class="fin-tagihan is-sisa">
              <div class="fin-tagihan-baris"><span>Sisa tagihan</span><b>${idr(t.sisa)}</b></div>
              <p>Catat pelunasannya dulu, atau tetap selesaikan — sisanya tercatat sebagai piutang.</p>
              <button type="button" class="btn btn-outline btn-sm" onclick="finCatatPelunasan()">Catat pelunasan</button>
            </div>`;
          }

          function _finRender() {
            const o = _finOrder;
            const isi = document.getElementById('fin-isi');
            if (!o || !isi) return;
            const sub = document.getElementById('fin-sub');
            if (sub) sub.textContent = `${o.nomor_order || ''} · ${o.customer_nama || 'Walk-in'}`;
            // Ketikan catatan jadwal tidak boleh hilang saat tagihan selesai dimuat
            const catatan = document.getElementById('fin-jadwal-catatan')?.value ?? '';
            const sibuk = _finBusy.has(o.id);
            const dis = sibuk ? ' disabled' : '';
            const st = o.status;
            // Jalur bertahap lama: cara serahnya sudah tersirat dari statusnya
            const tersirat = st === 'picked_up' ? 'diambil' : st === 'installation_done' ? 'dipasang' : null;
            const urutan = tersirat ? [tersirat] : st === 'installation_scheduled' ? ['dipasang', 'diambil'] : ['diambil', 'dipasang'];
            const bisaJadwal = st === 'production_done' || st === 'handover_pending';
            const label = window.AppWorkflow.CARA_SERAH;
            const opsi = urutan.map(cara => `
              <button type="button" class="fin-opsi" data-cara="${cara}" onclick="finSelesaikan('${cara}', this)"${dis}>
                <span class="fin-opsi-ikon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${_FIN_IKON[cara]}</svg></span>
                <span class="fin-opsi-teks"><b>${tersirat ? 'Selesaikan' : esc(label[cara])}</b><small>${esc(_FIN_SUB[cara])}</small></span>
              </button>`).join('');
            const jadwal = !bisaJadwal ? '' : _finJadwal ? `
              <div class="fin-jadwal">
                <label class="lbl" for="fin-jadwal-catatan">Catatan jadwal (opsional)</label>
                <textarea class="inp" id="fin-jadwal-catatan" rows="3" maxlength="500" placeholder="Mis. Sabtu 10.00 — alamat & kontak di lokasi">${esc(catatan)}</textarea>
                <div class="fin-jadwal-aksi">
                  <button type="button" class="btn btn-ghost btn-sm" onclick="finJadwalBuka(false)"${dis}>Batal</button>
                  <button type="button" class="btn btn-acc btn-sm" id="fin-jadwal-simpan" onclick="finJadwalkan(this)"${dis}>Jadwalkan pemasangan</button>
                </div>
              </div>` : `
              <button type="button" class="fin-jadwal-buka" onclick="finJadwalBuka(true)"${dis}>Belum terpasang? Jadwalkan pemasangan</button>`;
            isi.innerHTML = `
              ${_finTagihanHtml()}
              <div class="fin-tanya">${tersirat ? 'Tutup order ini?' : 'Bagaimana order ini diserahkan?'}</div>
              <div class="fin-pilihan" role="group" aria-label="Cara serah">${opsi}</div>
              ${jadwal}`;
          }

          function finJadwalBuka(buka) {
            _finJadwal = !!buka;
            _finRender();
            if (buka) setTimeout(() => document.getElementById('fin-jadwal-catatan')?.focus(), 30);
          }

          function finSelesaikan(cara, btn) {
            return _finKirim({ status: 'done', cara_serah: cara }, btn);
          }

          function finJadwalkan(btn) {
            const catatan = document.getElementById('fin-jadwal-catatan')?.value.trim() || '';
            return _finKirim({ status: 'installation_scheduled', ...(catatan ? { catatan_timeline: catatan } : {}) }, btn);
          }

          async function _finKirim(body, btn) {
            const o = _finOrder;
            if (!o || _finBusy.has(o.id)) return;
            _finBusy.add(o.id);
            const tombol = [...document.querySelectorAll('#mo-finalisasi .mbd button')];
            tombol.forEach(b => { b.disabled = true; });
            btn?.setAttribute('aria-busy', 'true');
            try {
              const res = await api('PUT', `/orders/${o.id}`, body);
              if (_finOrder?.id === o.id) tutupFinalisasi();
              await _finSesudah(o, body.status, res);
              if (res?.warnings?.length) res.warnings.forEach(w => toast(w, 'warn'));
              toast(body.status === 'done'
                ? `Order selesai — ${(window.AppWorkflow.CARA_SERAH[body.cara_serah] || '').toLowerCase()}`
                : 'Pemasangan dijadwalkan — tim produksi diberi tahu');
            } catch {
              // api() sudah menampilkan pesan Worker (periode tutup buku, status berubah, dst.)
              if (_finOrder?.id === o.id) {
                tombol.forEach(b => { if (b.isConnected) b.disabled = false; });
                btn?.removeAttribute('aria-busy');
              }
            } finally {
              _finBusy.delete(o.id);
            }
          }

          // Sinkron state lokal sesudah PUT berhasil — papan, daftar, dan modal langsung benar
          // tanpa menunggu broadcast realtime.
          async function _finSesudah(o, status, res) {
            const patch = { status, updated_at: res?.updated_at || o.updated_at };
            const ti = TIMELINE_ORDERS.findIndex(x => x.id === o.id);
            if (ti >= 0) {
              // Order selesai keluar dari papan; jadwal pasang tetap di kolom Finalisasi
              if (status === 'done') TIMELINE_ORDERS.splice(ti, 1);
              else TIMELINE_ORDERS[ti] = { ...TIMELINE_ORDERS[ti], ...patch, status_sejak: new Date().toISOString() };
              setState('TIMELINE_ORDERS', TIMELINE_ORDERS);
            }
            syncOrdRowPatch(o.id, patch);
            if (status === 'done') _ordOverdueSet.delete(o.id);
            if (document.getElementById('page-timeline')?.classList.contains('on')) rTimeline();
            if (document.querySelector('.page.on')?.id === 'page-penjualan') loadAndRenderOrders();
            if (_oj?.id === o.id) {
              _oj = setState('_oj', { ..._oj, ...patch });
              if (document.getElementById('mo-ord')?.classList.contains('on')) {
                _ojTimeline = await api('GET', `/orders/${o.id}/timeline`).catch(() => _ojTimeline) || [];
                if (_oj?.id === o.id) renderOrdModal();
              }
            }
          }

          // Sisa tagihan → buka order di mode Penjualan (form pembayaran tampil) lalu fokus
          // ke nominal. Sheet ditutup; Selesaikan lagi sesudah pelunasan tercatat.
          async function finCatatPelunasan() {
            const o = _finOrder;
            if (!o) return;
            tutupFinalisasi();
            await openOrd(o.id);
            // openOrd (±60 ms) dan editor catatan (Quill, dimuat asinkron) sengaja melepas fokus
            // sesudah modal terbuka supaya keyboard HP tidak muncul sendiri — fokus nominal baru
            // sesudah editor terpasang (maks ±2 dtk; hitungan putaran, bukan jam).
            for (let i = 0; i < 40; i++) {
              await new Promise(r => setTimeout(r, 50));
              const wrap = document.getElementById('ord-cat-editor-wrap');
              if (i >= 2 && (!wrap || wrap.classList.contains('ql-container'))) break;
            }
            await new Promise(r => setTimeout(r, 50));
            const inp = document.getElementById('pay-nom');
            if (!inp || !document.getElementById('mo-ord')?.classList.contains('on')) return;
            inp.scrollIntoView({ block: 'center' });
            inp.focus();
          }

          window.bukaFinalisasi = bukaFinalisasi;
