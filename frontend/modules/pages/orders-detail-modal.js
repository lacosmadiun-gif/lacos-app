          function setOrdView(v) {
            _ordViewOverride = v;
            const seg = document.getElementById('mo-ord-view-seg');
            if (seg) seg.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.v === v));
            renderOrdModal();
          }

          function closeOrdModal() {
            cModal('mo-ord');
            if (_backToPembukuan) {
              _backToPembukuan = false;
              _finTab = 'transaksi';
              go('keuangan');
            }
          }
          async function openOrd(id, opts = {}) {
            const fromPembukuan = opts === true || opts?.source === 'pembukuan';
            // Tanpa izin penjualan (Desainer, Produksi, Marketing): selalu mode Timeline
            // baca-saja, dari mana pun dibuka (Dashboard, Ctrl+K, Pelanggan). Mode Penjualan
            // memuat harga katalog serta tombol batal & hapus.
            const fromTimeline = opts?.source === 'timeline' || (!fromPembukuan && !hasPermission('penjualan'));
            const uang = bolehLihatUangOrder();
            _oj = setState('_oj', ORDERS.find((o) => o.id === id)
              || _ordRows.find((o) => o.id === id)
              || TIMELINE_ORDERS.find((o) => o.id === id)
              || null);
            if (!_oj) {
              const fetched = await api('GET', `/orders/${id}`).catch(() => null);
              if (fetched?.id) _oj = setState('_oj', fetched);
            }
            // Kalau order dari timeline tapi belum ada di ORDERS, sync ke ORDERS
            if (_oj && !ORDERS.find(o => o.id === id)) ORDERS.unshift(_oj);
            if (_oj && !_ordRows.find(o => o.id === id) && document.querySelector('.page.on')?.id === 'page-penjualan') _ordRows.unshift(_oj);
            if (!_oj) return;
            _editItemId = null;
            _ordViewOverride = null;
            if (fromPembukuan) {
              _ordModalSource = setState('_ordModalSource', 'pembukuan');
              _ordSnapshot = setState('_ordSnapshot', true);
            } else if (fromTimeline) {
              _ordModalSource = setState('_ordModalSource', 'timeline');
              _ordSnapshot = setState('_ordSnapshot', true);
              _backToPembukuan = false;
            } else {
              _ordModalSource = setState('_ordModalSource', 'penjualan');
              _ordSnapshot = setState('_ordSnapshot', false);
              _backToPembukuan = false;
            }
            // Akun kas, pembayaran, dan SPH hanya untuk form uang — Worker menyensornya untuk
            // peran lain, jadi tidak perlu diminta.
            if (uang && !ACCOUNTS.length) await loadAkun().catch(() => { });
            if (!LABELS.length) {
              api('GET', '/labels').then(d => { if (Array.isArray(d)) LABELS = d; }).catch(() => {});
            }
            _ojLabels = [];
            api('GET', `/orders/${id}/labels`).then(d => {
              _ojLabels = Array.isArray(d) ? d : [];
              const wrap = document.getElementById('ord-labels-wrap');
              if (wrap) wrap.innerHTML = _renderOrdLabelPills();
            }).catch(() => {});
            const [itemsRes, paysRes, timelineRes, attRes, docsRes, tasksRes] = await Promise.allSettled([
              api('GET', `/orders/${id}/items`),
              uang ? api('GET', `/orders/${id}/payments`) : Promise.resolve([]),
              api('GET', `/orders/${id}/timeline`),
              fetch(WORKER_URL + `/orders/${id}/attachments`, {
                credentials: 'include',
                headers: authHeaders(),
              }).then(async (r) => {
                if (!r.ok) return [];
                const d = await r.json().catch(() => []);
                return Array.isArray(d) ? d : [];
              }),
              uang ? fetch(WORKER_URL + `/orders/${id}/documents?type=sph`, {
                credentials: 'include',
                headers: authHeaders(),
              }).then(async (r) => {
                if (!r.ok) return [];
                const d = await r.json().catch(() => []);
                return Array.isArray(d) ? d : [];
              }) : Promise.resolve([]),
              api('GET', `/tasks?entity_type=order&entity_id=${id}`),
            ]);
            _ojItems = setState('_ojItems', itemsRes.status === 'fulfilled' ? (itemsRes.value || []) : []);
            _ojPays = setState('_ojPays', paysRes.status === 'fulfilled' ? (paysRes.value || []) : []);
            _ojTimeline = timelineRes.status === 'fulfilled' ? (timelineRes.value || []) : [];
            _ojAttachments = attRes.status === 'fulfilled' ? (attRes.value || []) : [];
            _ojDocs = docsRes.status === 'fulfilled' ? (Array.isArray(docsRes.value) ? docsRes.value : []) : [];
            _ojTasks = tasksRes.status === 'fulfilled' ? (Array.isArray(tasksRes.value) ? tasksRes.value : []) : [];
            _updOrdTotal();
            _updOrdPaid();
            _ordTaxMode = !!((_oj?.tax_ppn) || (_oj?.tax_pph));
            try {
              await renderOrdModal();
            } catch (err) {
              console.error('[openOrd] error rendering modal:', err);
            }
            oModal('mo-ord');
            try {
              if (document.activeElement && typeof document.activeElement.blur === 'function') {
                document.activeElement.blur();
              }
              setTimeout(() => {
                if (document.activeElement && typeof document.activeElement.blur === 'function') {
                  document.activeElement.blur();
                }
              }, 60);
            } catch (_) {}
          }
          // ── Open order dari buku besar (snapshot/read-only) ──
          async function openOrdFromPembukuan(id) {
            _backToPembukuan = true;
            _ordSnapshot = setState('_ordSnapshot', true); // Read-only snapshot mode
            await openOrd(id, { source: 'pembukuan' }); // Preserve snapshot flags
          }
          async function openOrdFromTimeline(id) {
            _backToPembukuan = false;
            _ordSnapshot = setState('_ordSnapshot', true);
            await openOrd(id, { source: 'timeline' });
          }
          let _oiTipe = 'produk',
            _oiRef = null,
            _payTipe = 'dp',
            _editItemId = null,
            _showFinanceInfo = false,
            _ordTaxMode = false;
          // Markdown ringan buat tampilan read-only Catatan/Deskripsi: **bold**, *italic*,
          // "- item" list, [text](url) link. Textarea saat edit tetap plain text apa adanya —
          // ini cuma dipakai buat rendering, bukan syntax yang perlu diajarkan ke user.
          function mdLiteInlineFmt(s) {
            return esc(s)
              .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
              .replace(/\*(.+?)\*/g, '<em>$1</em>')
              .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
          }
          function mdLite(text) {
            const raw = String(text || '');
            if (!raw.trim()) return '—';
            let html = '', inList = false;
            for (const line of raw.split('\n')) {
              const trimmed = line.trim();
              const isBullet = /^[-*]\s+/.test(trimmed);
              if (isBullet) {
                if (!inList) { html += '<ul style="margin:4px 0;padding-left:18px">'; inList = true; }
                html += `<li>${mdLiteInlineFmt(trimmed.replace(/^[-*]\s+/, ''))}</li>`;
              } else {
                if (inList) { html += '</ul>'; inList = false; }
                html += trimmed ? `<div>${mdLiteInlineFmt(line)}</div>` : '<div style="height:8px"></div>';
              }
            }
            if (inList) html += '</ul>';
            return html;
          }
          // Sama kayak mdLite tapi tanpa placeholder '—' — dipakai buat nge-load konten awal ke Quill.
          function mdLiteToEditorHtml(text) {
            const raw = String(text || '');
            return raw.trim() ? mdLite(raw) : '';
          }
          // Versi satu-baris buat kartu kanban (Timeline) — dipotong ellipsis lewat CSS, jadi baris
          // baru/bullet cukup digabung pakai spasi, bukan <div>/<ul> block yang bakal merusak nowrap.
          function mdLiteInline(text) {
            const raw = String(text || '');
            if (!raw.trim()) return '';
            const joined = raw.split('\n').map(l => l.trim().replace(/^[-*]\s+/, '')).filter(Boolean).join(' ');
            return mdLiteInlineFmt(joined);
          }
          // Serialize balik konten Quill (HTML) ke format markdown-lite yang SAMA dipakai mdLite()
          // di atas — supaya format simpanan (kolom orders.catatan) TIDAK berubah. Konsumen lain
          // (kartu kanban Timeline, dokumen SPH/SPK, PDF) tetap terima plain text apa adanya, jadi
          // nggak perlu disentuh sama sekali.
          // Keterbatasan yang disengaja: bold+italic bertumpuk (mis. ***teks***) tidak dijamin
          // round-trip sempurna — regex mdLite() nggak nangani ambiguitas emphasis bertingkat.
          function quillDomToMdLite(rootEl) {
            function inlineToMd(node) {
              if (node.nodeType === Node.TEXT_NODE) return node.textContent;
              if (node.nodeType !== Node.ELEMENT_NODE) return '';
              const tag = node.tagName.toLowerCase();
              if (tag === 'img') return ''; // paste gambar nggak didukung di sini — pakai Lampiran
              if (tag === 'br') return '\n';
              const inner = Array.from(node.childNodes).map(inlineToMd).join('');
              if (tag === 'strong' || tag === 'b') return inner ? `**${inner}**` : '';
              if (tag === 'em' || tag === 'i') return inner ? `*${inner}*` : '';
              if (tag === 'a') {
                const href = node.getAttribute('href') || '';
                return /^https?:\/\//i.test(href) ? `[${inner}](${href})` : inner;
              }
              return inner;
            }
            function blockToMd(node) {
              if (node.nodeType === Node.TEXT_NODE) return node.textContent;
              if (node.nodeType !== Node.ELEMENT_NODE) return '';
              if (node.tagName.toLowerCase() === 'ul') {
                return Array.from(node.children).map(li => `- ${inlineToMd(li).trim()}`).join('\n');
              }
              return inlineToMd(node).trim();
            }
            return Array.from(rootEl.childNodes).map(blockToMd).join('\n').replace(/\n{3,}/g, '\n\n').trim();
          }
          // Quill rich-text editor buat Catatan/Deskripsi — WYSIWYG asli (format langsung kelihatan
          // sambil ngetik, satu kotak, bukan textarea+preview terpisah), matching behavior Trello.
          // Data yang DISIMPAN tetap markdown-lite plain text (lihat catatan di quillDomToMdLite di
          // atas) — Quill cuma dipakai sebagai lapisan editing, bukan format penyimpanan baru.
          let _ordCatQuill = null;
          let _ordCatEditorGen = 0;
          function canEditOrdBrief(isReadOnly, isTimelineSnapshot) {
            // Buku besar tetap snapshot murni. Di Penjualan dan Timeline, brief utama
            // boleh disempurnakan tanpa mengubah brief revisi yang sudah masuk riwayat.
            return !isReadOnly || isTimelineSnapshot;
          }
          async function initOrdCatEditor(catatanValue) {
            const gen = ++_ordCatEditorGen;
            if (!document.getElementById('ord-cat-editor-wrap')) return;
            await AppModuleLoader.ensureCss(APP_CDN_LIBS.QUILL_CSS);
            await AppModuleLoader.ensureLib(APP_CDN_LIBS.QUILL_JS);
            // Kalau ada render/init lain nyusul selagi library masih di-load (mis. user pindah tab
            // atau nambah item), batalkan instance ini — jangan bikin Quill dobel/nempel ke node basi.
            if (gen !== _ordCatEditorGen) return;
            const wrap = document.getElementById('ord-cat-editor-wrap');
            if (!wrap) return;
            const Delta = Quill.import('delta');
            _ordCatQuill = new Quill(wrap, {
              theme: 'snow',
              placeholder: 'Tambah catatan untuk order ini...',
              modules: {
                toolbar: [['bold', 'italic'], [{ list: 'bullet' }], ['link']],
                clipboard: { matchers: [['img', () => new Delta()]] },
              },
            });
            // Tooltip native di tombol toolbar — icon 'link' bawaan Quill (mirip paperclip) sering
            // dikira tombol lampirkan gambar, padahal cuma buat sisip hyperlink manual.
            const _boldBtn = wrap.parentElement?.querySelector('.ql-toolbar button.ql-bold');
            if (_boldBtn) _boldBtn.title = 'Tebal';
            const _italicBtn = wrap.parentElement?.querySelector('.ql-toolbar button.ql-italic');
            if (_italicBtn) _italicBtn.title = 'Miring';
            const _listBtn = wrap.parentElement?.querySelector('.ql-toolbar button.ql-list[value="bullet"]');
            if (_listBtn) _listBtn.title = 'Daftar bullet';
            const _linkBtn = wrap.parentElement?.querySelector('.ql-toolbar button.ql-link');
            if (_linkBtn) _linkBtn.title = 'Sisipkan tautan (bukan buat lampiran gambar)';
            // Klik langsung buka link di tab baru — tanpa munculin tooltip kecil bawaan Quill
            // (edit/remove/visit) dulu. Pakai capture:true di ancestor biar handler ini jalan
            // duluan sebelum click listener tooltip milik Quill sendiri yang nempel di .ql-editor.
            // Ctrl/Cmd+click tetap dibiarkan lolos ke Quill kalau user perlu edit/hapus link-nya.
            wrap.addEventListener('click', (e) => {
              if (e.ctrlKey || e.metaKey) return;
              const a = e.target.closest && e.target.closest('a[href]');
              if (a && wrap.contains(a)) {
                e.preventDefault();
                e.stopPropagation();
                window.open(a.getAttribute('href'), '_blank', 'noopener,noreferrer');
              }
            }, true);
            const html = mdLiteToEditorHtml(catatanValue);
            if (html) _ordCatQuill.clipboard.dangerouslyPasteHTML(html);
            // Defensif: Hilangkan auto-focus pada editor catatan & elemen aktif saat modal dibuka
            // (mencegah keyboard virtual di HP/mobile meledak/muncul otomatis).
            try {
              if (_ordCatQuill && typeof _ordCatQuill.blur === 'function') _ordCatQuill.blur();
              if (document.activeElement && typeof document.activeElement.blur === 'function') document.activeElement.blur();
            } catch (_) {}
            // Guard: baru anggap "blur" (dan simpan) kalau sebelumnya beneran pernah fokus dulu —
            // hindari save sia-sia kalau Quill nembak selection-change(null) pas baru di-mount.
            let hasFocused = false;
            _ordCatQuill.on('selection-change', (range) => {
              if (range !== null) { hasFocused = true; return; }
              if (hasFocused && _ordCatQuill) saveOrdCatatan(quillDomToMdLite(_ordCatQuill.root));
            });
            // Auto-linkify URL yang diketik/paste (kayak Trello) — tanpa ini user harus select teks
            // + klik tombol link manual tiap kali, padahal ekspektasinya otomatis kayak app lain.
            const URL_FULL_RE = /^https?:\/\/\S+$/;
            _ordCatQuill.on('text-change', (delta, _old, source) => {
              if (source !== 'user') return;
              let idx = 0;
              delta.ops.forEach((op) => {
                if (typeof op.insert === 'string') {
                  const inserted = op.insert;
                  // Quill mewarisi format inline (termasuk link) ke karakter baru yang diketik persis
                  // di batas akhir teks yang sudah ber-format — tanpa guard ini, lanjut ngetik apapun
                  // setelah URL bakal ikut ke-link-in terus-menerus. Lucuti link yang ke-inherit itu
                  // segera kalau teks yang baru diketik BUKAN url yang sama persis.
                  if (op.attributes && op.attributes.link && op.attributes.link !== inserted.trim()) {
                    _ordCatQuill.formatText(idx, inserted.length, 'link', false, 'api');
                  } else if (/\s$/.test(inserted)) {
                    const upTo = idx + inserted.length;
                    const context = _ordCatQuill.getText(Math.max(0, upTo - 500), Math.min(500, upTo));
                    const m = context.match(/(https?:\/\/\S+)(\s)$/);
                    if (m) {
                      const url = m[1];
                      const start = upTo - m[0].length;
                      const fmt = _ordCatQuill.getFormat(start, url.length);
                      if (!fmt.link) _ordCatQuill.formatText(start, url.length, 'link', url, 'api');
                    }
                  } else {
                    const trimmed = inserted.trim();
                    if (trimmed && URL_FULL_RE.test(trimmed)) {
                      const off = inserted.indexOf(trimmed);
                      const fmt = _ordCatQuill.getFormat(idx + off, trimmed.length);
                      if (!fmt.link) _ordCatQuill.formatText(idx + off, trimmed.length, 'link', trimmed, 'api');
                    }
                  }
                  idx += inserted.length;
                } else if (op.retain) {
                  idx += op.retain;
                }
              });
            });
          }
          function _renderOrdActivityLog() {
            const stLabel = (s) => (s && ORD_ST[s]?.label) || s || '—';
            return _ojTimeline.length ? `<div class="act-timeline">${_ojTimeline.map(t => {
              const isRevisi = t.status_to === 'revision_requested';
              const isLunas = t.status_to === 'lunas' || t.status_to === 'selesai';
              const userNama = t.user_nama || 'System';
              const initials = userNama.slice(0, 2).toUpperCase();
              const userAvatar = t.avatar_url || t.user_avatar || (typeof USERS !== 'undefined' && Array.isArray(USERS) ? USERS.find(u => (u.id && (u.id === t.user_id || u.id === t.created_by)) || (u.nama && u.nama.toLowerCase() === userNama.toLowerCase()))?.avatar_url : null);
              const hasAvatar = userAvatar && String(userAvatar).startsWith('http');
              const avCls = isRevisi ? 'act-av is-revisi' : (isLunas ? 'act-av is-ok' : 'act-av');
              const avHtml = hasAvatar
                ? `<img src="${esc(userAvatar)}" class="${avCls}" onerror="this.outerHTML='<div class=\\'${avCls}\\'>${esc(initials)}</div>'" />`
                : `<div class="${avCls}">${esc(initials)}</div>`;
              const at = new Date(t.created_at).toLocaleString('id-ID', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
              const actionTitle = t.action || (t.status_to ? 'Perubahan Status' : 'Aktivitas Order');
              const badgeCls = isRevisi ? 'act-st-badge st-to is-revisi' : 'act-st-badge st-to';
              const noteCls = isRevisi ? 'act-note is-revisi' : 'act-note';

              // Icon selector based on action
              let actIcon = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M12 8v4l3 3"/><circle cx="12" cy="12" r="9"/></svg>';
              if (actionTitle.toLowerCase().includes('upload') || actionTitle.toLowerCase().includes('lampiran')) {
                actIcon = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48"/></svg>';
              } else if (actionTitle.toLowerCase().includes('ubah') || actionTitle.toLowerCase().includes('nama') || actionTitle.toLowerCase().includes('edit')) {
                actIcon = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/></svg>';
              } else if (actionTitle.toLowerCase().includes('konfirmasi') || actionTitle.toLowerCase().includes('selesai')) {
                actIcon = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M20 6 9 17l-5-5"/></svg>';
              } else if (isRevisi) {
                actIcon = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><circle cx="12" cy="12" r="10"/><line x1="12" x2="12" y1="8" y2="12"/><line x1="12" x2="12.01" y1="16" y2="16"/></svg>';
              }

              // ONLY show status flow IF status ACTUALLY changed (status_from !== status_to)
              const statusChanged = t.status_from && t.status_to && t.status_from !== t.status_to;
              const flowHtml = statusChanged ? `
                <div class="act-flow">
                  <span class="act-st-badge">${esc(stLabel(t.status_from))}</span>
                  <span class="u-t10 u-text3">→</span>
                  <span class="${badgeCls}">${esc(stLabel(t.status_to))}</span>
                </div>` : '';

              const noteHtml = t.catatan ? `<div class="${noteCls}">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="flex-shrink:0;margin-top:1px"><path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z"/><polyline points="14 2 14 8 20 8"/></svg>
                <span>${esc(t.catatan)}</span>
              </div>` : '';

              return `<div class="act-item">
                ${avHtml}
                <div class="act-head">
                  <span class="act-user">${esc(userNama)}</span>
                  <span class="act-time">${esc(at)}</span>
                </div>
                <div class="act-body">
                  <div class="act-title">${actIcon}<span>${esc(actionTitle)}</span></div>
                  ${flowHtml}
                  ${noteHtml}
                </div>
              </div>`;
            }).join('')}</div>` : `<div style="color:var(--text3);font-size:12px;padding:16px 0;text-align:center">Belum ada riwayat aktivitas</div>`;
          }


          async function renderOrdModal() {
            const o = _oj;
            const st = ORD_ST[o.status] || ORD_ST.draft;
            const isTimelineSnapshot = _ordSnapshot && _ordModalSource === 'timeline';
            document.getElementById('mo-ord')?.classList.toggle('timeline-card-mode', isTimelineSnapshot);
            const isCS = bolehLihatUangOrder();
            const showFinanceValues = isCS && !isTimelineSnapshot;
            document.getElementById('mo-ord-num').textContent = o.nomor_order;
            const finBtn = document.getElementById('mo-ord-finance-btn');
            if (finBtn) finBtn.style.visibility = showFinanceValues ? 'visible' : 'hidden';
            const taxBtn = document.getElementById('mo-ord-tax-btn');
            if (taxBtn) {
              taxBtn.style.display = showFinanceValues ? 'flex' : 'none';
              taxBtn.style.color = _ordTaxMode ? 'var(--info)' : 'var(--text3)';
            }
            const badge = document.getElementById('mo-ord-badge');
            badge.textContent = st.label;
            badge.style.color = st.color;
            badge.style.background = st.bg;
            // ── Audit badge (hanya order done yang punya material) ──
            const auditBadge = document.getElementById('mo-ord-audit-badge');
            if (auditBadge) {
              const hasMat = _ojItems.some(it => it.tipe === 'material' || it.tipe === 'produk');
              if (o.status === 'done' && hasMat) {
                const isAudited = !!o.material_audited_at;
                auditBadge.textContent = isAudited ? 'Teraudit' : 'Belum Diaudit';
                auditBadge.style.color   = isAudited ? 'var(--success)'  : 'var(--warning)';
                auditBadge.style.background = isAudited ? 'rgba(16,185,129,.12)' : 'rgba(249,115,22,.12)';
                auditBadge.style.display = '';
              } else {
                auditBadge.style.display = 'none';
              }
            }
            // ── Computed values ──
            // Dibulatkan ke rupiah penuh di tiap langkah — hindari sisa desimal (mis. dari harga
            // satuan hasil hitung P×L) merembes ke form pembayaran yang tidak support desimal.
            // Rumusnya di order-workflow.js (hitungTagihan) — dipakai juga sheet Selesaikan.
            if (_ordDiscModeOrderId !== o.id) { _ordDiscMode = Number(o.diskon_flat) > 0 ? 'flat' : 'pct'; _ordDiscModeOrderId = o.id; }
            const ppnRate = await (window.getGlobalPpnRate ? window.getGlobalPpnRate() : Promise.resolve(0.12));
            const {
              sub, discPct, discFlat, discMode, discNom, dpp, taxPpn, taxPph, ppnAmount, pphAmount, total, paid, sisa, pct,
            } = window.AppWorkflow.hitungTagihan({ order: o, items: _ojItems, pays: _ojPays, ppnRate, discMode: _ordDiscMode });
            // ── Flags ──
            // 'negotiation' diperlakukan sama kayak 'draft' buat rail/editability — deal belum
            // final, harga/diskon/tipe order masih lumrah berubah selama proses nego jalan.
            const isDraftLikeStatus = (s) => s === 'draft' || s === 'negotiation';
            // Untuk draft/negotiation order: paksa isDraft=true, reset override kalau sempat keisi 'live'
            if (isDraftLikeStatus(o.status) && _ordViewOverride === 'live') _ordViewOverride = null;
            const isDraft = _ordViewOverride ? _ordViewOverride === 'draft' : isDraftLikeStatus(o.status);
            // ── Capability flags (eksplisit, dihitung sekali) ──
            // isReadOnly      : snapshot read-only (timeline/pembukuan) — tidak bisa apa-apa
            // canEditFields   : edit customer/tipe/deadline — hanya draft/negotiation & bukan snapshot
            // canEditCommercial: edit diskon/pajak — dibuka sepanjang order masih aktif.
            // Order done/cancelled tetap final karena order done sudah dapat memiliki jurnal akuntansi.
            // canManagePayment: catat/hapus pembayaran — semua order dari Penjualan (draft & live)
            const isReadOnly = _ordSnapshot;
            const canEditFields = !isReadOnly && isDraft;
            const canEditCommercial = !isReadOnly && !['done', 'cancelled'].includes(o.status);
            const canManagePayment = !isReadOnly;
            // Refund: izin eksak penjualan:refund (Worker memeriksa hal yang sama). Order yang
            // sudah selesai hanya bisa merefund kelebihan bayar — pendapatannya sudah diakui.
            const canRefundPerm = canManagePayment && hasExactPermission('penjualan:refund');
            const refundMax = o.status === 'done' ? Math.max(0, -sisa) : Math.max(0, paid);
            const canRefund = showFinanceValues && canRefundPerm && refundMax > 0;
            const lockOrdEdits = !canEditFields; // alias lama: gating khusus EDIT FIELD order
            // canEditItems: tambah/edit/hapus item — dibuka sepanjang fase desain, dikunci begitu
            // dikirim ke produksi (antrean cetak/cutting atau langsung ke rakit), karena setelah itu
            // BOM/qty dipakai buat potong stok & COGS.
            const ITEM_EDITABLE_STATUSES = ['draft', 'negotiation', 'confirmed', 'design_in_progress', 'design_review', 'revision_requested', 'design_approved'];
            const canEditItems = !isReadOnly && ITEM_EDITABLE_STATUSES.includes(o.status);
            const lockOrdItems = !canEditItems;
            const allowStatusAction = _ordModalSource !== 'pembukuan';
            const canManageAttachment = _ordModalSource !== 'pembukuan';
            const canEditCatatan = canEditOrdBrief(isReadOnly, isTimelineSnapshot);
            const canEditChecklist = hasPermission('tasks') && (!lockOrdEdits || isTimelineSnapshot);
            const canShowDangerAction = _ordModalSource === 'penjualan';
            const hasDPPayment = _ojPays.some(p => p.tipe && p.tipe.toLowerCase() === 'dp');
            const _hasDim = _ojItems.some(it => it.panjang && it.lebar);
            const curType = o.order_type || 'design_prod';
            const ordTypeDisabled = lockOrdEdits || !isDraftLikeStatus(o.status) ? 'disabled' : '';
            const sisaLabel = sisa <= 0 ? 'Lunas' : idr(sisa);
            const sisaColor = sisa <= 0 ? 'var(--success)' : 'var(--danger-soft)';
            // ── Sync & show/hide STATUS toggle (hanya untuk order non-draft) ──
            const seg = document.getElementById('mo-ord-view-seg');
            if (seg) {
              seg.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.v === (isDraft ? 'draft' : 'live')));
              const toggleWrap = seg.parentElement;
              if (toggleWrap) toggleWrap.style.display = (isDraftLikeStatus(o.status) || isTimelineSnapshot) ? 'none' : '';
            }
            // ── Action button computation (pre-render) ──
            let actLabel = '', actNext = '', actDisabled = false, actHint = '', actFinalisasi = false;
            let act2Label = '', act2Next = '', act2Kind = '';
            if (allowStatusAction) {
              const nxt = window.AppWorkflow.nextAction(o, { roleCategory: _userRoleCategory, userRole: _userRole });
              if (nxt) {
                actLabel = nxt.label;
                actNext = nxt.next;
                // Finalisasi: pilih cara serah (diambil/dipasang/jadwal pasang) di sheet Selesaikan
                actFinalisasi = !!nxt.finalisasi;
                if (nxt.next === 'confirmed' || nxt.next === 'negotiation') {
                  const hasCust = o.customer_nama && o.customer_nama.trim();
                  const hasItems = _ojItems.length > 0;
                  if (!hasCust || !hasItems) { actDisabled = true; actHint = !hasCust ? 'Isi nama pelanggan dulu' : 'Tambah minimal 1 item dulu'; }
                  // Sama dengan penjaga di Worker: konfirmasi wajib nomor WhatsApp
                  // (di order, atau di data pelanggan yang tertaut).
                  else if (nxt.next === 'confirmed' && typeof ordHasWhatsapp === 'function' && !ordHasWhatsapp(o)) { actDisabled = true; actHint = 'Isi nomor WhatsApp pelanggan dulu'; }
                }
              }
              // "Jadwalkan Pasang" kini pilihan di sheet Selesaikan
              if (hasPermission('penjualan') && o.status === 'design_review') {
                act2Label = 'Minta Revisi';
                act2Kind = 'revision';
              } else if (nxt?.alt) {
                // Pilihan kedua tahap produksi: "Langsung ke Rakit", "Selesai, tanpa Rakit", dst.
                act2Label = nxt.alt.label;
                act2Next = nxt.alt.next;
              }
            }
            // ── Danger action ──
            const dangerActionHtml = canShowDangerAction && CAN_CANCEL.includes(o.status)
              ? `<div style="border:1px solid rgba(232,41,58,.24);background:rgba(232,41,58,.07);border-radius: var(--r-sm);padding:10px 12px;margin-top:4px">
                  <div style="display:flex;align-items:center;justify-content:space-between;gap:12px">
                    <div class="u-min0">
                      <div class="od-section-title" style="margin:0 0 3px;color:var(--accent2)">Area Risiko</div>
                      <div style="font-size:11px;color:var(--text2);line-height:1.45">Batalkan hanya jika order memang tidak lanjut. Sistem akan menolak jika stok produksi sudah dipotong.</div>
                    </div>
                    <button class="btn btn-danger btn-sm u-shrink0" onclick="cancelOrder()">Batalkan</button>
                  </div>
                </div>`
              : canShowDangerAction && (o.status === 'done' || o.status === 'cancelled')
                ? `<div style="border:1px solid rgba(232,41,58,.24);background:rgba(232,41,58,.07);border-radius: var(--r-sm);padding:10px 12px;margin-top:4px">
                    <div style="display:flex;align-items:center;justify-content:space-between;gap:12px">
                      <div class="u-min0">
                        <div class="od-section-title" style="margin:0 0 3px;color:var(--accent2)">Area Risiko</div>
                        <div style="font-size:11px;color:var(--text2);line-height:1.45">Hapus order hanya untuk koreksi data. Sistem akan menolak jika stok produksi sudah dipotong.</div>
                      </div>
                      <button class="btn btn-danger btn-sm u-shrink0" onclick="delOrder()">Hapus</button>
                    </div>
                  </div>`
                : '';
            // ── SVGs ──
            const dotS = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><circle cx="12" cy="12" r="1"/><circle cx="12" cy="5" r="1"/><circle cx="12" cy="19" r="1"/></svg>`;
            const xS = `<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>`;
            const printSvg = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><path d="M6 9V3a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v6"/><rect x="6" y="14" width="12" height="8" rx="1"/></svg>`;
            const stLabel = (s) => (s && ORD_ST[s]?.label) || s || '—';
            // ── HPP computation ──
            function computeItemHppAmt(it) {
              if (!it.hpp) return 0;
              if (it.tipe === 'material' && it.panjang && it.lebar) {
                const mat = M.find(m => String(m.id) === String(it.ref_id || it.material_id || ''));
                if (mat) {
                  const sat = (it.satuan || '').replace(/\xc2/g, '').trim().toLowerCase();
                  let qtyBase = Number(it.qty) || 0;
                  if (mat.u1 && sat === mat.u1.toLowerCase() && mat.v1) qtyBase /= Number(mat.v1);
                  else if (mat.u2 && sat === mat.u2.toLowerCase() && mat.v2) qtyBase /= Number(mat.v2);
                  return qtyBase * Number(it.hpp);
                }
              }
              return (Number(it.qty) || 0) * Number(it.hpp);
            }
            const totalHpp = _ojItems.reduce((a, it) => a + computeItemHppAmt(it), 0);
            // Kolom baris item lewat kelas, bukan grid inline: di HP baris bertumpuk (nama + ⋯,
            // lalu angka); dari tablet grid px-nya sama persis seperti dulu (_core.css .od-items--*).
            const itemRowCls = `od-item-row od-items--${_hasDim ? 'dim' : 'plain'}${showFinanceValues ? ' od-items--fin' : ''}${showFinanceValues && _showFinanceInfo ? ' od-items--hpp' : ''}`;
            // ── Item rows ──
            const itemRows = _ojItems.map((it) => {
              const itDim = !!(it.panjang && it.lebar);
              if (it.id === _editItemId && !lockOrdItems) {
                const saveSvg = `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"><path d="M20 6 9 17l-5-5"/></svg>`;
                return `<div class="${itemRowCls} od-item-row--edit">
                  <span class="od-it-nama" style="display:flex;align-items:center;gap:4px;min-width:0;overflow:hidden">
                    <span style="font-size:12px;overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;flex:1">${esc(it.nama)}<span style="font-size:10px;color:var(--text3);margin-left:5px;text-transform:capitalize">${it.tipe}</span></span>
                    <button class="btn-icon" style="flex-shrink:0;width:18px;height:18px;color:var(--text3);font-size:15px;line-height:1" onclick="cancelEditOrdItem()" title="Batal">×</button>
                  </span>
                  ${_hasDim ? (itDim ? `<input type="number" id="ei-p-${it.id}" value="${it.panjang || ''}" min="0" step="any" class="inp od-it-inp od-it-inp--kecil" aria-label="Panjang"><input type="number" id="ei-l-${it.id}" value="${it.lebar || ''}" min="0" step="any" class="inp od-it-inp od-it-inp--kecil" aria-label="Lebar">` : `<span class="u-t11 u-text3 u-tc od-it-angka od-it-p is-kosong">—</span><span class="u-t11 u-text3 u-tc od-it-angka od-it-l is-kosong">—</span>`) : ''}
                  <input type="number" id="ei-qty-${it.id}" value="${itDim ? (it.jumlah || 1) : it.qty}" min="0.01" step="any" class="inp od-it-inp" aria-label="Jumlah">
                  <span class="od-it-angka od-it-unit" style="font-size:10px;color:var(--text3);text-align:center;align-self:center">${esc(itDim ? 'pcs' : (it.satuan || (it.tipe === 'material' ? (M.find(m => String(m.id) === String(it.ref_id))?.u || 'pcs') : 'pcs')))}</span>
                  ${showFinanceValues ? `<input type="number" id="ei-harga-${it.id}" value="${it.harga_satuan}" min="0" step="1" class="inp od-it-inp od-it-inp--kanan" aria-label="Harga satuan">` : ''}
                  ${showFinanceValues && _showFinanceInfo ? `<span class="od-it-angka od-it-hpp" style="text-align:right;font-size:11px;color:var(--text3);align-self:center">${it.hpp ? idr(computeItemHppAmt(it)) : '—'}</span>` : ''}
                  <button class="btn btn-sm btn-acc od-it-aksi" style="padding:0;width:24px;height:24px;display:flex;align-items:center;justify-content:center;margin:auto;min-height:24px" onclick="saveEditOrdItem('${it.id}')" title="Simpan">${saveSvg}</button>
                </div>`;
              }
              const hppAmt = computeItemHppAmt(it);
              const subAmt = (Number(it.qty) || 0) * (Number(it.harga_satuan) || 0);
              const margin = it.harga_satuan && hppAmt > 0 ? Math.round((1 - hppAmt / subAmt) * 100) : null;
              const qtyVal = itDim ? (it.jumlah || 1) : it.qty;
              const itMat = it.tipe === 'material' && it.ref_id ? M.find(m => String(m.id) === String(it.ref_id)) : null;
              const unitVal = itDim ? 'pcs' : (it.satuan || itMat?.u || 'pcs');
              // Enrich with product service-type from in-memory PRODUCTS array
              const _itProd = it.tipe !== 'material' && it.ref_id
                ? (PRODUCTS || []).find(p => p.id === it.ref_id)
                : null;
              const _isJasa = _itProd?.is_service === true;
              const _jasaSvcType = _itProd?.service_type || null;
              const _jasaBadge = _isJasa
                ? `<span style="font-size:10px;background:${_jasaSvcType === 'vendor' ? 'rgba(59,130,246,.15)' : 'rgba(16,185,129,.12)'};color:${_jasaSvcType === 'vendor' ? 'var(--info)' : 'var(--success)'};padding:1px 5px;border-radius:3px;margin-left:4px;font-weight:600">${_jasaSvcType === 'vendor' ? 'Jasa Vendor' : 'Jasa In-House'}</span>`
                : '';
              const kosong = itDim ? '' : ' is-kosong';
              return `<div class="${itemRowCls}">
                <span class="od-it-nama" style="overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;min-width:0" title="${esc(it.nama)}">${esc(it.nama)}<span style="font-size:10px;color:var(--text3);margin-left:5px;text-transform:capitalize">${it.tipe}</span>${_jasaBadge}</span>
                ${_hasDim ? `<span class="u-tc u-t11 od-it-angka od-it-p${kosong}">${itDim ? it.panjang : '—'}</span><span class="u-tc u-t11 od-it-angka od-it-l${kosong}">${itDim ? it.lebar : '—'}</span>` : ''}
                <span class="u-tc od-it-angka od-it-qty">${qtyVal}</span>
                <span class="u-tc u-t10 u-text3 od-it-angka od-it-unit">${esc(unitVal)}</span>
                ${showFinanceValues ? `<span class="u-tr u-fw600 od-it-angka od-it-sub">${idr(it.qty * it.harga_satuan)}</span>` : ''}
                ${showFinanceValues && _showFinanceInfo ? `<span class="u-tr u-t11 u-text3 od-it-angka od-it-hpp">${hppAmt > 0 ? idr(hppAmt) : '—'}${margin !== null ? `<span style="font-size:10px;margin-left:4px;color:var(--success-bright)">${margin}%</span>` : ''}</span>` : ''}
                <button class="dot-btn od-it-aksi" style="width:24px;height:24px;display:${lockOrdItems ? 'none' : 'block'}" onclick="ctxOrdItem(event,'${it.id}')" aria-label="Menu item">${dotS}</button>
              </div>`;
            }).join('');
            // ── Pay rows ──
            const payRows = _ojPays.map(p => {
              // Refund tersimpan sebagai baris bernilai negatif (tipe 'refund').
              const isRefund = p.tipe === 'refund' || Number(p.nominal) < 0;
              const tipeLabel = p.tipe === 'dp' && p.nomor_seq ? `DP #${p.nomor_seq}` : isRefund ? 'Refund' : p.tipe;
              // Pembayaran order selesai tidak bisa dihapus (Worker menolak) — pakai Refund.
              const bisaHapus = isRefund ? canRefundPerm : (canManagePayment && o.status !== 'done');
              // Catatan tampil di bawah nominal: alasan refund, atau "Tunai — diterima …, kembalian …".
              return `<div class="od-pay-row"${isRefund && p.catatan ? ` title="${esc(p.catatan)}"` : ''}>
                <span style="font-size:10px;font-weight:700;text-transform:uppercase;color:${isRefund ? 'var(--danger-soft)' : 'var(--text3)'};min-width:72px">${esc(tipeLabel)}</span>
                <span style="flex:1;font-weight:500${isRefund ? ';color:var(--danger-soft)' : ''}">${isRefund ? '−' + idr(Math.abs(Number(p.nominal) || 0)) : idr(p.nominal)}${p.catatan ? `<span class="od-pay-cat">${esc(p.catatan)}</span>` : ''}</span>
                <span class="u-t10 u-text3">${new Date(p.created_at).toLocaleDateString('id-ID')}</span>
                <button aria-label="${isRefund ? 'Batalkan refund' : 'Hapus'}" class="btn-icon" onclick="delOrdPay('${p.id}')" style="display:${bisaHapus ? 'block' : 'none'}">${xS}</button>
              </div>`;
            }).join('');
            // ── Summary HTML (for rail) ──
            const hasTax = taxPpn || taxPph;
            const showTaxSection = _ordTaxMode && (canEditCommercial || hasTax);
            const _taxPill = (field, label, active) => `<button onclick="saveOrdTax('${field}',${!active})" style="background:${active ? 'var(--info)' : 'var(--card2)'};border:1px solid ${active ? 'var(--info)' : 'var(--border2)'};color:${active ? '#fff' : 'var(--text2)'};border-radius:6px;padding:3px 9px;font-size:11px;font-weight:600;font-family:var(--font);cursor:pointer;line-height:1.4">${label}</button>`;
            const taxRowsHtml = !showTaxSection ? '' : canEditCommercial
              ? `<div class="od-sum-row u-text3"><span>DPP</span><span>${idr(dpp)}</span></div><div class="od-sum-row"><span>${_taxPill('tax_ppn', 'PPN ' + (ppnRate*100) + '%', taxPpn)}</span><span style="color:var(--info)">${taxPpn ? '+' + idr(ppnAmount) : '—'}</span></div><div class="od-sum-row"><span>${_taxPill('tax_pph', 'PPh 23 2%', taxPph)}</span><span style="color:var(--danger-soft)">${taxPph ? '-' + idr(pphAmount) : '—'}</span></div>`
              : `<div class="od-sum-row u-text3"><span>DPP</span><span>${idr(dpp)}</span></div>${taxPpn ? `<div class="od-sum-row"><span class="u-text2">PPN ${ppnRate*100}%</span><span style="color:var(--info)">+${idr(ppnAmount)}</span></div>` : ''}${taxPph ? `<div class="od-sum-row"><span class="u-text2">PPh 23 2%</span><span style="color:var(--danger-soft)">-${idr(pphAmount)}</span></div>` : ''}`;
            const summaryRowsHtml = `
              <div class="od-sum-row"><span>Subtotal</span><span>${idr(sub)}</span></div>
              ${canEditCommercial ? `<div class="od-sum-row"><span style="display:flex;align-items:center;gap:5px;color:var(--text2)">Diskon<span style="display:inline-flex;border:1px solid var(--border2);border-radius:4px;overflow:hidden"><button onclick="ordDiscMode('pct')" style="background:${discMode==='pct'?'var(--accent)':'var(--card2)'};color:${discMode==='pct'?'#fff':'var(--text3)'};border:none;padding:2px 7px;font-size:10px;font-weight:700;cursor:pointer;font-family:var(--font)">%</button><button onclick="ordDiscMode('flat')" style="background:${discMode==='flat'?'var(--accent)':'var(--card2)'};color:${discMode==='flat'?'#fff':'var(--text3)'};border:none;padding:2px 7px;font-size:10px;font-weight:700;cursor:pointer;font-family:var(--font)">Rp</button></span><input id="ord-disc-input" type="number" min="0" ${discMode==='pct'?'max="100" ':''}step="any" value="${discMode==='flat'?(discFlat||''):(discPct||'')}" class="spn od-disc-inp" style="width:${discMode==='flat'?'80':'44'}px">${discMode==='pct'?'%':''}</span><span style="color:var(--danger-soft)">${discNom > 0 ? '-' + idr(discNom) : '—'}</span></div>` : discNom > 0 ? `<div class="od-sum-row"><span class="u-text2">Diskon ${discMode==='flat'?idr(discFlat):'('+discPct+'%)'}</span><span style="color:var(--danger-soft)">-${idr(discNom)}</span></div>` : ''}
              ${taxRowsHtml}
              <div class="od-sum-row" style="font-weight:700;font-size:14px;border-top:1px solid var(--border);padding-top:6px;margin-top:4px"><span>Total</span><span>${idr(total)}</span></div>
              <div class="od-sum-row" style="margin-top:8px"><span class="u-text3">Terbayar</span><span style="color:var(--success-bright)">${idr(paid)}</span></div>
              <div class="od-sum-row"><span class="u-fw600">Sisa</span><span style="font-weight:700;color:${sisaColor}">${sisaLabel}</span></div>`;
            const finInfoHtml = showFinanceValues && _showFinanceInfo && totalHpp > 0 ? `
              <div style="border-top:1px solid var(--border);margin-top:6px;padding-top:6px">
                <div class="od-sum-row"><span class="u-text3 u-t11">Total HPP</span><span class="u-t12 u-text3">${idr(totalHpp)}</span></div>
                <div class="od-sum-row"><span style="font-size:12px;font-weight:700;color:var(--success-bright)">Estimasi Profit</span><span style="font-size:13px;font-weight:700;color:var(--success-bright)">${idr(total - totalHpp)}</span></div>
                <div class="od-sum-row"><span class="u-t10 u-text3">Margin</span><span style="font-size:11px;color:var(--success-bright)">${sub > 0 ? Math.round((1 - totalHpp / sub) * 100) : 0}%</span></div>
              </div>` : '';
            // ── Payment form (shared) ──
            const _payTipeHtml = !hasDPPayment
              ? `<div class="od-seg mini" id="pay-tipe-seg">
                  <button data-v="dp" class="${_payTipe === 'dp' ? 'on' : ''}" onclick="setPayTipe('dp')">DP</button>
                  <button data-v="lunas" class="${_payTipe === 'lunas' ? 'on' : ''}" onclick="setPayTipe('lunas')">Lunas</button>
                </div>`
              : `<div class="od-seg mini" id="pay-tipe-seg">
                  <button data-v="pelunasan" class="on" onclick="setPayTipe('pelunasan')">Pelunasan</button>
                </div>`;
            // ── Refund form (uang kembali ke pelanggan → Dr Uang Muka / Cr kas-bank) ──
            const refundFormHtml = !canRefund ? '' : _ordRefundOpenFor === o.id ? `
              <div class="u-mb6">
                <div class="od-section-title u-mb6">Refund ke Pelanggan</div>
                <div class="u-flex u-ac u-g6 u-mb6">
                  <input class="inp spn u-f1 u-border" id="refund-nom" type="text" inputmode="numeric" placeholder="Maks ${idr(refundMax)}" autocomplete="off" oninput="this.value=fmtNomInput(this.value)">
                  <button class="btn btn-ghost btn-sm u-shrink0" onclick="toggleRefundForm(false)">Batal</button>
                  <button class="btn btn-acc btn-sm u-shrink0" id="refund-add-btn" onclick="addOrdRefund(${refundMax})">Refund</button>
                </div>
                <input class="inp u-w100 u-border u-mb6" id="refund-note" type="text" maxlength="200" placeholder="Alasan refund (opsional)">
                ${_cselHtml('refund-account-sel', [{val:'',label:'— Akun asal uang —'}, ...ACCOUNTS.map(a => ({val:a.id,label:`${esc(a.nama)} (${a.tipe})`}))], '', 'font-size:11px')}
              </div>`
              : `<button class="btn btn-ghost btn-sm u-mb6" onclick="toggleRefundForm(true)">Refund ke pelanggan</button>`;
            const payFormHtml = ((showFinanceValues && canManagePayment && sisa > 0) ? `
              <div>
                <div class="od-section-title" style="margin-bottom:6px">Catat Pembayaran</div>
                ${_payTipeHtml}
                <div style="display:flex;gap:6px;align-items:center;margin:6px 0">
                  <input class="inp spn u-f1 u-border" id="pay-nom" type="text" inputmode="numeric" placeholder="Nominal..." autocomplete="off" data-sisa="${sisa}" oninput="this.value=fmtNomInput(this.value);hitungKembalian()">
                  <button class="btn btn-ghost btn-sm" onclick="fillPayNominal(${sisa})" style="flex-shrink:0;font-size:11px;padding:0 8px;height:33px;white-space:nowrap;min-height:33px">Isi Sisa</button>
                  <button class="btn btn-acc btn-sm" id="pay-add-btn" onclick="addOrdPay()" style="flex-shrink:0;width:33px;height:33px;padding:0;display:flex;align-items:center;justify-content:center;min-height:33px" title="Catat"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M20 6 9 17l-5-5"/></svg></button>
                </div>
                ${_cselHtml('pay-account-sel', [{val:'',label:'— Pilih akun —'}, ...ACCOUNTS.map(a => ({val:a.id,label:`${esc(a.nama)} (${a.tipe})`}))], '', 'font-size:11px')}
                <div class="pay-tunai" id="pay-tunai" hidden>
                  <label class="pay-tunai-lbl" for="pay-terima">Uang dari pelanggan</label>
                  <input class="inp spn u-border" id="pay-terima" type="text" inputmode="numeric" placeholder="Uang diterima..." autocomplete="off" oninput="this.value=fmtNomInput(this.value);hitungKembalian()">
                  <div class="pay-tunai-cepat" id="pay-tunai-cepat"></div>
                  <div class="pay-kembalian" id="pay-kembalian" aria-live="polite"></div>
                </div>
              </div>` : '') + refundFormHtml;
            // ── Snapshot banner ──
            const snapBannerHtml = isTimelineSnapshot
              ? ''
              : (_ordModalSource === 'pembukuan'
                ? `<div style="background:rgba(79,163,224,.1);border:1px solid rgba(79,163,224,.3);border-radius: var(--r-sm);padding:8px 12px;font-size:11px;color:var(--info);margin-bottom:2px">Mode baca dari Keuangan — buka dari halaman Penjualan untuk mengedit.</div>`
                : '');
            // ── Stage timeline visual (for live rail) ──
            const _stageKeys = ['design', 'production', 'delivery'];
            const _stageLbls = { design: 'Desain', production: 'Produksi', delivery: 'Finalisasi' };
            const getStageCls = (key) => {
              const ordSt = o.status;
              const dDone = ['design_approved', 'ready_for_production', 'ready_for_assembly', 'in_production', 'production_done', 'handover_pending', 'picked_up', 'installation_scheduled', 'installation_done', 'done'].includes(ordSt);
              const pDone = ['production_done', 'handover_pending', 'picked_up', 'installation_scheduled', 'installation_done', 'done'].includes(ordSt);
              const dAct  = ['confirmed', 'design_in_progress', 'design_review', 'revision_requested'].includes(ordSt);
              const pAct  = ['design_approved', 'ready_for_production', 'ready_for_assembly', 'in_production'].includes(ordSt);
              if (key === 'design')     return dDone ? 'stg-done' : dAct ? 'stg-act' : '';
              if (key === 'production') return pDone ? 'stg-done' : pAct ? 'stg-act' : '';
              if (key === 'delivery')   return ['picked_up', 'installation_done', 'done'].includes(ordSt) ? 'stg-done' : ['production_done', 'handover_pending', 'installation_scheduled'].includes(ordSt) ? 'stg-act' : '';
              return '';
            };
            const stageHeroHtml = `
              <div style="font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:.6px;color:var(--text3);margin-bottom:8px">Progres Pengerjaan</div>
              <div class="od-stage-row">
                ${_stageKeys.map((key, i) => {
                  const cls = getStageCls(key);
                  const isLast = i === _stageKeys.length - 1;
                  return `<div class="od-stage-node ${cls}">
                      <div class="od-stage-dot">${cls === 'stg-done' ? '&#10003;' : String(i + 1)}</div>
                      <span class="od-stage-label">${_stageLbls[key]}</span>
                    </div>${!isLast ? `<div class="od-stage-line ${cls === 'stg-done' ? 'fill' : ''}"></div>` : ''}`;
                }).join('')}
              </div>`;
            // ── Next task card ──
            const _taskCount = Array.isArray(_ojTasks) ? _ojTasks.length : 0;
            const _doneCount = Array.isArray(_ojTasks) ? _ojTasks.filter(t => t.status === 'done').length : 0;
            const checklistItemsHtml = _taskCount
              ? _ojTasks.map(t => `
                  <div class="od-check-row">
                    <input type="checkbox" ${t.status==='done'?'checked':''} ${canEditChecklist ? `onchange="toggleChecklistItem('${t.id}',this.checked)"` : 'disabled'}>
                    <span class="od-check-title ${t.status==='done'?'done':''}">${esc(t.title)}</span>
                    ${t.created_by_user?.nama ? `<span class="od-check-meta">${esc(t.created_by_user.nama)}</span>` : (t.assigned_role ? `<span class="od-check-meta">${esc(t.assigned_role)}</span>` : '')}
                    ${canEditChecklist ? `<button class="btn-icon" onclick="deleteChecklistItem('${t.id}')" style="opacity:0.35;flex-shrink:0;padding:1px" title="Hapus"><svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg></button>` : ''}
                  </div>`).join('')
              : `<div class="od-check-empty">Belum ada checklist item</div>`;
            const checklistFormHtml = canEditChecklist
              ? `<div class="od-check-add"><input class="inp od-ck-inp" id="ck-new-input" placeholder="Tambah checklist..." onkeydown="if(event.key==='Enter'){addChecklistItem('${o.id}');event.preventDefault()}"><button class="btn btn-sm btn-ghost" onclick="addChecklistItem('${o.id}')" style="width:32px;padding:0;display:flex;align-items:center;justify-content:center;flex-shrink:0" title="Tambah"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M5 12h14"/><path d="M12 5v14"/></svg></button></div>`
              : '';
            const latestRevisionEntry = [..._ojTimeline].reverse().find(t =>
              t.status_to === 'revision_requested' && t.catatan && String(t.catatan).trim()
            );
            const showLatestRevisionBrief = latestRevisionEntry && Number(o.revision_count || 0) > 0 &&
              ['revision_requested', 'design_in_progress', 'design_review'].includes(o.status);
            const revisionBriefHtml = showLatestRevisionBrief ? `
              <div class="od-section od-revision-brief ${isTimelineSnapshot ? 'od-card-section' : ''}">
                <div class="od-section-title">Brief Revisi Terbaru</div>
                <div class="od-revision-brief-text">${esc(latestRevisionEntry.catatan)}</div>
              </div>` : '';
            // ── Riwayat / Activity Log Timeline ──
            const riwayatHtml = _renderOrdActivityLog();
            // ── Rail footer buttons ──
            const hintHtml = actHint
              ? `<div id="mo-ord-hint" style="font-size:10px;color:var(--warning)">${actHint}</div>`
              : '<div id="mo-ord-hint" style="display:none"></div>';
            const actOnclick = actFinalisasi ? `bukaFinalisasi('${o.id}')` : `advOrdStatus('${actNext}')`;
            const actBtnHtml = actLabel
              ? `<button id="mo-ord-act" class="btn btn-acc btn-lg btn-block" ${actDisabled ? 'disabled style="opacity:.5;cursor:not-allowed"' : `onclick="${actOnclick}"`}>${actLabel}</button>` : '';
            const act2BtnHtml = act2Label
              ? `<button id="mo-ord-act2" class="btn btn-ghost btn-block" style="${act2Kind === 'revision' ? 'color:var(--accent2)' : ''}" onclick="${act2Kind === 'revision' ? 'reqRevisi()' : `advOrdStatus('${act2Next}')`}">${act2Label}</button>` : '';
            const lastSphDoc = Array.isArray(_ojDocs) ? _ojDocs.find(d => d.doc_type === 'sph') : null;
            const nextSphVersion = (Number(lastSphDoc?.version) || 0) + 1;
            const docBtnStyle = 'height:31px;padding:0 8px;font-size:11px;display:flex;align-items:center;justify-content:center;gap:5px;min-width:0';
            const canCreateDocs = hasPermission('penjualan') && !isTimelineSnapshot;
            const sphDocHintHtml = lastSphDoc
              ? `SPH: ${esc(lastSphDoc.doc_number || ('V' + lastSphDoc.version))}`
              : `SPH berikutnya: v${nextSphVersion}`;
            const spkDisabled = isDraft;
            const spkBtnAttrs = spkDisabled
              ? `disabled title="SPK dibuat setelah order dikonfirmasi" style="opacity:.45;cursor:not-allowed;${docBtnStyle}"`
              : `onclick="printSPK()" style="${docBtnStyle}"`;
            const docActionsHtml = canCreateDocs ? `
              <div class="od-rail-card" style="padding:10px;display:grid;gap:8px">
                <div style="display:flex;align-items:center;justify-content:space-between;gap:8px">
                  <div class="od-section-title u-m0">Dokumen</div>
                  <div class="u-t10 u-text3 u-nowrap">${sphDocHintHtml}</div>
                </div>
                <div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px">
                  <button id="mo-ord-sph-btn" class="btn btn-outline" onclick="printSPH()" style="${docBtnStyle}">${printSvg}<span>SPH</span></button>
                  <button id="mo-ord-spk-btn" class="btn btn-outline" ${spkBtnAttrs}>${printSvg}<span>SPK</span></button>
                  <button id="mo-ord-nota-btn" class="btn btn-outline" onclick="printNota()" style="${docBtnStyle}">${printSvg}<span>Nota</span></button>
                </div>
              </div>` : '';
            const leftBtnHtml = _backToPembukuan
              ? `<button id="mo-ord-left-btn" class="btn btn-outline btn-block" onclick="closeOrdModal()">Kembali</button>` : '';
            // Bilah aksi (petunjuk + tombol status) dibungkus sendiri: di HP dipaku ke dasar
            // layar di kedua mode, sedangkan kartu Dokumen tetap di alur gulir. Dari tablet
            // pembungkusnya display:contents — susunan footer sama persis seperti sebelumnya.
            const aksiHtml = (actBtnHtml || act2BtnHtml)
              ? `<div class="od-rail-actions">${hintHtml}${actBtnHtml}${act2BtnHtml}</div>`
              : hintHtml;
            const _hasFooterContent = !!(actBtnHtml || act2BtnHtml || docActionsHtml || leftBtnHtml);
            const railFooterHtml = _hasFooterContent ? `
              <div class="od-rail-footer od-rail-card">
                ${aksiHtml}${docActionsHtml}${leftBtnHtml}
              </div>` : '<div class="od-rail-footer"></div>';
            const createdTxt = new Date(o.created_at).toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' });
            const deadlineTime = String(o.deadline_time || '').slice(0, 5);
            const deadlineTxt = o.deadline
              ? `${new Date(o.deadline).toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' })}${deadlineTime ? `, ${deadlineTime}` : ''}`
              : 'Belum diset';
            const orderTypeLabel = ({ design_prod: 'Produksi', direct: 'Direct', file_prod: 'File Prod', retail: 'Retail' })[curType] || curType;
            const orderTypeSectionHtml = isTimelineSnapshot ? '' : `
              <div class="od-section">
                <div class="od-section-title">Tipe Order</div>
                <div class="od-seg">
                  <button class="${curType === 'design_prod' ? 'on' : ''}" onclick="saveOrdType('design_prod')" ${ordTypeDisabled}>Produksi<small>Full timeline</small></button>
                  <button class="${curType === 'direct' ? 'on' : ''}" onclick="saveOrdType('direct')" ${ordTypeDisabled}>Direct<small>Langsung selesai</small></button>
                </div>
              </div>`;
            const customerSectionHtml = isTimelineSnapshot ? `
              <div class="od-snapshot-head">
                <div class="od-snapshot-eyebrow">
                  <span>Kartu timeline</span>
                  <span>${esc(createdTxt)}</span>
                </div>
                <div class="od-snapshot-top">
                  <div class="u-min0">
                    <div class="od-snapshot-name">${esc(o.customer_nama || 'Walk-in')}</div>
                    <div class="od-snapshot-sub">${esc(o.nomor_order || '')}</div>
                  </div>
                  <div class="od-snapshot-badges">
                    <span class="od-snapshot-pill" style="color:${st.color};background:${st.bg}">${esc(st.label)}</span>
                    <span class="od-snapshot-pill">${esc(orderTypeLabel)}</span>
                    ${o.revision_count > 0 ? `<span class="od-snapshot-pill warn">Revisi ${o.revision_count}x</span>` : ''}
                  </div>
                </div>
                <div class="od-snapshot-grid">
                  <div class="od-snapshot-info">
                    <div class="od-snapshot-label">Telepon</div>
                    <div class="od-snapshot-val">${esc(o.customer_telp || '-')}</div>
                  </div>
                  <div class="od-snapshot-info">
                    <div class="od-snapshot-label">Deadline</div>
                    <div class="od-snapshot-val">${esc(deadlineTxt)}</div>
                  </div>
                  <div class="od-snapshot-info">
                    <div class="od-snapshot-label">Dibuat</div>
                    <div class="od-snapshot-val">${esc(createdTxt)}</div>
                  </div>
                </div>
              </div>` : `
              <div class="od-section">
                <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:6px">
                  <div style="display:flex;align-items:center;gap:6px">
                    <span class="od-section-title u-m0">Pelanggan</span>
                    ${o.revision_count > 0 ? `<span style="font-size:10px;padding:1px 6px;border-radius:10px;background:var(--warning-dim);color:var(--warning)">Revisi ${o.revision_count}×</span>` : ''}
                  </div>
                  <span class="u-t10 u-text3">${createdTxt}</span>
                </div>
                <div style="display:flex;flex-direction:column;gap:8px">
                  <div style="display:grid;grid-template-columns:1.4fr 1fr;gap:8px">
                    <div style="position:relative">
                      <input class="inp" id="ord-cust-inp" value="${esc(o.customer_nama || '')}" placeholder="Nama pelanggan..."
                        oninput="ordCustSearch(this.value)" onfocus="ordCustSearch(this.value)"
                        onblur="setTimeout(()=>{ordCustHide();saveOrdCustomer(document.getElementById('ord-cust-inp')?.value||'');},200)" autocomplete="off" style="width:100%;box-sizing:border-box" ${lockOrdEdits ? 'disabled' : ''}>
                      <div id="ord-cust-list" class="mc-dd" style="display:none;position:absolute;top:calc(100% + 4px);left:0;right:0;z-index:var(--z-popover);max-height:180px;overflow-y:auto"></div>
                    </div>
                    <input class="inp u-w100 u-border" id="ord-telp-inp" type="tel" value="${esc(o.customer_telp || '')}" placeholder="No. WhatsApp" title="Nomor WhatsApp pelanggan — wajib sebelum order dikonfirmasi"
                      onblur="saveOrdTelp(this.value)" ${lockOrdEdits ? 'disabled' : ''}>
                  </div>
                  <input class="inp u-w100 u-border" id="ord-email-inp" type="email" value="${esc(o.customer_email || '')}" placeholder="Email"
                    onblur="saveOrdEmail(this.value)" ${lockOrdEdits ? 'disabled' : ''}>
                  <div class="od-deadline-field">
                    <label class="lbl">Tentukan Deadline</label>
                    <div class="od-deadline-controls">
                      <div class="dp-wrap" id="ord-deadline-inp-wrap"><div class="dp-trigger" id="ord-deadline-inp-trigger" onclick="dpToggle('ord-deadline-inp')"${lockOrdEdits ? ' style="opacity:.5;pointer-events:none"' : ''}><svg class="dp-ico" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 2v4"/><path d="M16 2v4"/><rect width="18" height="18" x="3" y="4" rx="2"/><path d="M3 10h18"/></svg><span class="dp-val${o.deadline?'':' ph'}" id="ord-deadline-inp-label">${o.deadline?_dpFmtDisp(o.deadline):'Pilih tanggal'}</span></div><input type="hidden" id="ord-deadline-inp" value="${esc(o.deadline||'')}"></div>
                      <div class="ord-time-wrap" id="ord-deadline-time-wrap">
                        <svg class="ord-time-ico" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/></svg>
                        <button type="button" class="ord-time-trigger${deadlineTime ? '' : ' ph'}" id="ord-deadline-time-trigger" onclick="ordTimeToggle(event)" ${lockOrdEdits ? 'disabled' : ''}>
                          <span id="ord-deadline-time-label">${esc(deadlineTime || 'Pilih jam')}</span>
                        </button>
                        <input type="hidden" id="ord-deadline-time-inp" value="${esc(deadlineTime)}">
                      </div>
                    </div>
                  </div>
                </div>
              </div>`;
            const infoGroupHtml = isTimelineSnapshot ? `${orderTypeSectionHtml}${customerSectionHtml}` : `
              <div class="od-info-group">
                <div class="od-info-top">
                  <div class="od-seg u-f1">
                    <button class="${curType === 'design_prod' ? 'on' : ''}" onclick="saveOrdType('design_prod')" ${ordTypeDisabled}>Produksi<small>Full timeline</small></button>
                    <button class="${curType === 'direct' ? 'on' : ''}" onclick="saveOrdType('direct')" ${ordTypeDisabled}>Direct<small>Langsung selesai</small></button>
                  </div>
                  <div class="od-deadline-controls od-info-deadline">
                    <div class="dp-wrap" id="ord-deadline-inp-wrap"><div class="dp-trigger" id="ord-deadline-inp-trigger" onclick="dpToggle('ord-deadline-inp')"${lockOrdEdits ? ' style="opacity:.5;pointer-events:none"' : ''}><svg class="dp-ico" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 2v4"/><path d="M16 2v4"/><rect width="18" height="18" x="3" y="4" rx="2"/><path d="M3 10h18"/></svg><span class="dp-val${o.deadline?'':' ph'}" id="ord-deadline-inp-label">${o.deadline?_dpFmtDisp(o.deadline):'Pilih tanggal'}</span></div><input type="hidden" id="ord-deadline-inp" value="${esc(o.deadline||'')}"></div>
                    <div class="ord-time-wrap" id="ord-deadline-time-wrap">
                      <svg class="ord-time-ico" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/></svg>
                      <button type="button" class="ord-time-trigger${deadlineTime ? '' : ' ph'}" id="ord-deadline-time-trigger" onclick="ordTimeToggle(event)" ${lockOrdEdits ? 'disabled' : ''}><span id="ord-deadline-time-label">${esc(deadlineTime || 'Pilih jam')}</span></button>
                      <input type="hidden" id="ord-deadline-time-inp" value="${esc(deadlineTime)}">
                    </div>
                  </div>
                </div>
                <div class="od-info-fields">
                  <div style="position:relative">
                    <input class="inp" id="ord-cust-inp" value="${esc(o.customer_nama || '')}" placeholder="Nama pelanggan..."
                      oninput="ordCustSearch(this.value)" onfocus="ordCustSearch(this.value)"
                      onblur="setTimeout(()=>{ordCustHide();saveOrdCustomer(document.getElementById('ord-cust-inp')?.value||'');},200)" autocomplete="off" style="width:100%;box-sizing:border-box" ${lockOrdEdits ? 'disabled' : ''}>
                    <div id="ord-cust-list" class="mc-dd" style="display:none;position:absolute;top:calc(100% + 4px);left:0;right:0;z-index:var(--z-popover);max-height:180px;overflow-y:auto"></div>
                  </div>
                  <input class="inp u-w100 u-border" id="ord-telp-inp" type="tel" value="${esc(o.customer_telp || '')}" placeholder="No. WhatsApp" title="Nomor WhatsApp pelanggan — wajib sebelum order dikonfirmasi"
                    onblur="saveOrdTelp(this.value)" ${lockOrdEdits ? 'disabled' : ''}>
                  <input class="inp u-w100 u-border" id="ord-email-inp" type="email" value="${esc(o.customer_email || '')}" placeholder="Email"
                    onblur="saveOrdEmail(this.value)" ${lockOrdEdits ? 'disabled' : ''}>
                </div>
                <div class="od-info-foot">
                  ${o.revision_count > 0 ? `<span style="font-size:10px;padding:1px 6px;border-radius:10px;background:var(--warning-dim);color:var(--warning)">Revisi ${o.revision_count}×</span>` : '<span></span>'}
                  <span class="u-t10 u-text3">${createdTxt}</span>
                </div>
              </div>`;
            // ══ BUILD LEFT SIDE (main) ══
            const catatanHtml = (canEditCatatan || o.catatan) ? `
              <div class="od-section ${isTimelineSnapshot ? 'od-card-section' : ''}">
                <div class="od-section-title">${canEditCatatan ? 'Brief Desain' : 'Brief Awal'}</div>
                ${canEditCatatan
                  ? `<div class="ord-cat-quill"><div id="ord-cat-editor-wrap"></div></div>`
                  : `<div style="font-size:13px;color:${o.catatan ? 'var(--text)' : 'var(--text3)'};line-height:1.5">${mdLite(o.catatan)}</div>`
                }
              </div>` : '';
            const checklistMainHtml = !isDraft ? `
              <div class="od-section ${isTimelineSnapshot ? 'od-card-section' : ''}">
                <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:${_taskCount > 0 ? '6px' : '8px'}">
                  <div class="od-section-title u-m0">Checklist</div>
                  ${_taskCount > 0 ? `<span class="u-t11 u-fw700 u-text3">${_doneCount}/${_taskCount}</span>` : ''}
                </div>
                ${_taskCount > 0 ? `<div class="od-paybar-slim" style="margin-bottom:8px"><div class="od-paybar-slim-fill" style="width:${Math.round(_doneCount / _taskCount * 100)}%"></div></div>` : ''}
                <div class="od-check-list">${checklistItemsHtml}</div>
                ${checklistFormHtml}
              </div>` : '';
            const timelineActivityHtml = isTimelineSnapshot ? `
              <div class="od-section od-card-section od-card-activity">
                <div class="od-card-section-head">
                  <div class="od-section-title u-m0">Aktivitas</div>
                  <span id="ord-activity-count">${_ojTimeline.length} aktivitas</span>
                </div>
                <div id="ord-activity-list">${riwayatHtml}</div>
              </div>` : '';
            const mainHtml = `
              ${snapBannerHtml}
              ${infoGroupHtml}
              <div class="od-section ${isTimelineSnapshot ? 'od-card-section' : ''}">
                <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:6px">
                  <span class="od-section-title u-m0">Item (${_ojItems.length})</span>
                  ${!lockOrdItems ? `<div class="od-seg mini">
                    <button id="oi-tp-produk" class="${_oiTipe==='produk'?'on':''}" onclick="setOiTipe('produk')">Produk</button>
                    <button id="oi-tp-material" class="${_oiTipe==='material'?'on':''}" onclick="setOiTipe('material')">Material</button>
                  </div>` : ''}
                </div>
                ${!lockOrdItems ? `<div>
                  <div style="display:flex;gap:6px;align-items:center;margin-bottom:6px">
                    <div style="flex:1;min-width:0;position:relative">
                      <input class="inp u-w100 u-border" id="oi-search" placeholder="Pilih produk..." oninput="oiSearch(this.value)" onfocus="oiSearch(this.value)" onblur="setTimeout(oiHideList,150)" autocomplete="off">
                      <div id="oi-list" class="mc-dd" style="display:none;position:absolute;top:calc(100% + 4px);left:0;right:0;z-index:var(--z-popover);max-height:200px;overflow-y:auto"></div>
                    </div>
                    <input class="inp spn" id="oi-qty" type="number" min="0.001" step="any" value="1" style="width:56px;flex-shrink:0;box-sizing:border-box">
                    <div id="oi-harga-disp" style="min-width:80px;padding:8px 10px;background:var(--card2);border:1px solid var(--border2);border-radius: var(--r-sm);font-size:12px;text-align:right;color:var(--text2);flex-shrink:0;white-space:nowrap">—</div>
                    <button class="btn btn-acc btn-sm" onclick="addOrdItem()" style="flex-shrink:0;width:33px;height:33px;padding:0;display:flex;align-items:center;justify-content:center;min-height:33px" title="Tambah"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M5 12h14"/><path d="M12 5v14"/></svg></button>
                  </div>
                  <div id="oi-satuan-wrap" style="display:none;gap:6px;align-items:center;margin-bottom:6px">
                    <span style="font-size:11px;color:var(--text3);flex-shrink:0;min-width:44px">Satuan:</span>
                    <select id="oi-satuan" class="inp od-oi-satuan" onchange="oiSatuanChange(this)"></select>
                    <span class="u-t10 u-text3 u-nowrap" id="oi-harga-per-sat"></span>
                  </div>
                  <div id="oi-dimension-wrap" style="display:none;gap:6px;align-items:center;margin-bottom:6px">
                    <span style="font-size:11px;color:var(--text3);flex-shrink:0;min-width:44px">P × L:</span>
                    <input type="number" id="oi-dim-p" class="inp spn u-f1 u-border" placeholder="Panjang" min="0" step="any" oninput="oiCalcDim()">
                    <span class="u-t13 u-text3 u-shrink0">×</span>
                    <input type="number" id="oi-dim-l" class="inp spn u-f1 u-border" placeholder="Lebar" min="0" step="any" oninput="oiCalcDim()">
                    <span class="u-t13 u-text3 u-shrink0">×</span>
                    <input type="number" id="oi-dim-n" class="inp spn" placeholder="Jml" min="1" step="1" value="1" style="width:44px;flex-shrink:0;box-sizing:border-box" oninput="oiCalcDim()">
                    <span id="oi-dim-result" style="font-size:10px;color:var(--text3);white-space:nowrap;flex-shrink:0;min-width:60px"></span>
                  </div>
                </div>` : ''}
                ${_ojItems.length
                  ? `<div class="${itemRowCls} od-item-head"><span>Nama</span>${_hasDim ? '<span class="u-tc">P</span><span class="u-tc">L</span>' : ''}<span class="u-tc">Qty</span><span class="u-tc">Unit</span>${showFinanceValues ? '<span class="u-tr">Subtotal</span>' : ''}${showFinanceValues && _showFinanceInfo ? '<span class="u-tr">HPP</span>' : ''}<span></span></div>${itemRows}`
                  : `<div style="color:var(--text3);font-size:12px;padding:6px 0">${lockOrdItems ? 'Tidak ada item' : 'Belum ada item — tambah di atas'}</div>`}
              </div>
              ${checklistMainHtml}
              ${revisionBriefHtml}
              ${catatanHtml}
              <!-- Daftar ekstensi ditulis eksplisit, BUKAN dihapus jadi accept-all:
                   di Android, accept yang hanya berisi MIME generik membuat picker
                   membuka kamera alih-alih berkas. Format desain (cdr/ai/psd/eps/
                   cdt/plt/dwg/dxf/indd) wajib ada — itu justru file kerja utama di
                   percetakan & signage, dan sebelumnya semuanya tidak bisa dipilih. -->
              <input type="file" id="ord-att-file" style="display:none" accept=".pdf,.doc,.docx,.xls,.xlsx,.csv,.txt,.zip,.rar,.7z,.cdr,.cdt,.ai,.eps,.psd,.indd,.svg,.dwg,.dxf,.plt,.tif,.tiff,image/*,video/*" multiple onchange="onOrdAttachmentPicked(event)">
              <details class="od-acc ${isTimelineSnapshot ? 'od-card-section' : ''}" id="ord-att-acc" open>
                <summary>
                  <span id="ord-att-title">Lampiran (${_ojAttachments.length})</span>
                  ${canManageAttachment ? `<button type="button" class="btn btn-ghost btn-sm" style="height:22px;padding:0 8px;font-size:11px;margin-right:4px;min-height:22px" onclick="event.preventDefault(); event.stopPropagation(); pickOrdAttachment();">+ Tambah</button>` : ''}
                </summary>
                <div class="od-acc-body" onclick="onOrdAttBodyClick(event)">
                  <div id="ord-att-list" style="display:grid;gap:5px">
                    ${_renderOrdAttList()}
                  </div>
                </div>
              </details>
              ${timelineActivityHtml}
              ${dangerActionHtml}`;
            // ══ BUILD RIGHT SIDE (rail) ══
            let railHtml;
            if (isDraft) {
              railHtml = `
                ${showFinanceValues ? `<div>
                  <div class="od-section-title" style="margin-bottom:8px">Ringkasan</div>
                  <div class="od-rail-kpis">
                    <div class="od-rail-kpi tot"><div class="od-kpi-label">Total</div><div class="od-kpi-val">${total ? idr(total) : '—'}</div></div>
                    <div class="od-rail-kpi"><div class="od-kpi-label">Status</div><div class="od-kpi-val" style="font-size:12px;color:${st.color}">${st.label}</div></div>
                    <div class="od-rail-kpi"><div class="od-kpi-label">Terbayar</div><div class="od-kpi-val" style="color:var(--success)">${idr(paid)}</div></div>
                    <div class="od-rail-kpi"><div class="od-kpi-label">Sisa</div><div class="od-kpi-val" style="color:${sisaColor}">${total ? sisaLabel : '—'}</div></div>
                  </div>
                </div>` : `<div class="od-rail-kpi"><div class="od-kpi-label">Status</div><div class="od-kpi-val" style="font-size:12px;color:${st.color}">${st.label}</div></div>`}
                ${showFinanceValues ? `<div style="display:flex;flex-direction:column;gap:7px">${summaryRowsHtml}${finInfoHtml}</div>` : ''}
                ${showFinanceValues && payRows ? `<div><div class="od-section-title" style="margin-bottom:6px">Riwayat Bayar</div>${payRows}</div>` : ''}
                ${payFormHtml}
                ${railFooterHtml}`;
            } else {
              if (isTimelineSnapshot) {
                railHtml = `
                <div class="od-rail-card od-trello-side-card">
                  <div class="od-section-title" style="margin-bottom:8px">Status</div>
                  <div class="od-rail-kpis">
                    <div class="od-rail-kpi"><div class="od-kpi-label">Tahap</div><div class="od-kpi-val" style="font-size:11px;color:${st.color}">${st.label}</div></div>
                    <div class="od-rail-kpi"><div class="od-kpi-label">Deadline</div><div class="od-kpi-val" style="font-size:11px;color:${o.deadline ? 'var(--text)' : 'var(--text3)'}">${deadlineTxt}</div></div>
                  </div>
                </div>
                <div>
                  <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:6px">
                    <span class="od-section-title u-m0">Label</span>
                    <button class="btn btn-ghost btn-sm" style="height:22px;padding:0 8px;font-size:11px;min-height:22px" onclick="openOrdLabelPicker(event)">+ Tambah</button>
                  </div>
                  <div id="ord-labels-wrap" style="display:flex;flex-wrap:wrap;gap:4px;min-height:18px">${_renderOrdLabelPills()}</div>
                </div>
                ${railFooterHtml}`;
              } else {
                railHtml = `
                <div class="od-rail-kpis">
                  <div class="od-rail-kpi"><div class="od-kpi-label">Status</div><div class="od-kpi-val" style="font-size:11px;color:${st.color}">${st.label}</div></div>
                  <div class="od-rail-kpi"><div class="od-kpi-label">Deadline</div><div class="od-kpi-val" style="font-size:11px;color:${o.deadline ? 'var(--text)' : 'var(--text3)'}">${deadlineTxt}</div></div>
                </div>
                <div>
                  <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:6px">
                    <span class="od-section-title u-m0">Label</span>
                    <button class="btn btn-ghost btn-sm" style="height:22px;padding:0 8px;font-size:11px;min-height:22px" onclick="openOrdLabelPicker(event)">+ Tambah</button>
                  </div>
                  <div id="ord-labels-wrap" style="display:flex;flex-wrap:wrap;gap:4px;min-height:18px">${_renderOrdLabelPills()}</div>
                </div>
                ${showFinanceValues ? `<div>
                  <div class="od-paybar-slim"><div class="od-paybar-slim-fill" style="width:${pct}%"></div></div>
                  <div style="display:flex;justify-content:space-between;margin-top:3px;margin-bottom:8px">
                    <span class="u-t11 u-text3">Pembayaran</span>
                    <span style="font-size:11px;font-weight:700;color:var(--success)">${pct}% · ${idr(paid)}</span>
                  </div>
                  <div style="display:flex;flex-direction:column;gap:7px">${summaryRowsHtml}${finInfoHtml}</div>
                </div>` : ''}
                ${showFinanceValues && payRows ? `<div><div class="od-section-title" style="margin-bottom:6px">Riwayat Bayar</div>${payRows}</div>` : ''}
                ${payFormHtml}
                <div>
                  <div class="od-section-title" style="margin-bottom:6px">Aktivitas</div>
                  <div id="ord-activity-list">${riwayatHtml}</div>
                </div>
                ${railFooterHtml}`;
              }
            }
            // ── SET innerHTML ──
            document.getElementById('mo-ord-main').innerHTML = mainHtml;
            document.getElementById('mo-ord-rail').innerHTML = railHtml;
            const _heroEl = document.getElementById('mo-ord-hero');
            if (_heroEl) { _heroEl.classList.toggle('show', !isDraft); _heroEl.innerHTML = !isDraft ? stageHeroHtml : ''; }
            // ── Post-render date picker ──
            dpInitFromEl('ord-deadline-inp', {
              ph: 'Pilih tanggal',
              disabled: lockOrdEdits,
              onChange: v => saveOrdDeadline(v),
              quickDays: [1, 3, 7, 14, 30],
              getBaseDate: () => _oj?.created_at || new Date(),
            });
            // ── Post-render ──
            if (canEditCatatan) { initOrdCatEditor(o.catatan).catch(() => {}); }
            else { _ordCatQuill = null; }
            const discInput = document.getElementById('ord-disc-input');
            if (discInput) { discInput.disabled = !canEditCommercial; discInput.onchange = () => saveOrdDiskon(discInput.value); }
            if (hasDPPayment && _payTipe === 'dp') _payTipe = 'pelunasan';
            else if (!hasDPPayment && _payTipe === 'pelunasan') _payTipe = 'dp';
            else if (_payTipe !== 'dp' && _payTipe !== 'lunas' && _payTipe !== 'pelunasan') _payTipe = !hasDPPayment ? 'dp' : 'pelunasan';
            setPayTipe(_payTipe);
            // Akun kas → kalkulator uang diterima & kembalian (orders-items-payments.js).
            CSEL_ONCHANGE['pay-account-sel'] = () => hitungKembalian();
            document.querySelectorAll('#mo-ord-main input[type="number"]:not(.spn)').forEach(_wrapNumInp);
            applyRpPrefixIn(document.getElementById('mo-ord-main'));
            ['produk', 'material'].forEach((x) => {
              const b = document.getElementById(`oi-tp-${x}`);
              if (b) b.className = _oiTipe === x ? 'on' : '';
            });
          }

          // ── MATERIAL AUDIT ──────────────────────────────────────────────────
          let _auditData = null;

          async function openMaterialAudit() {
            const o = _oj;
            if (!o) return;
            document.getElementById('mo-audit-title').textContent = `Audit Material — ${o.nomor_order || ''}`;
            document.getElementById('mo-audit-body').innerHTML = '<div style="padding:16px;font-size:12px;color:var(--text3)">Memuat data...</div>';
            document.getElementById('mo-audit-footer').style.display = 'none';
            oModal('mo-material-audit');
            try {
              _auditData = await api('GET', `/orders/${o.id}/material-audit`);
              renderAuditModal();
            } catch (e) {
              document.getElementById('mo-audit-body').innerHTML = `<div style="padding:16px;font-size:12px;color:var(--danger)">${e.message || 'Gagal memuat data audit'}</div>`;
            }
          }

          function renderAuditModal() {
            if (!_auditData) return;
            const { audited_at, items } = _auditData;
            const fq = v => { const n = Number(v) || 0; return n % 1 === 0 ? n.toLocaleString('id-ID') : n.toLocaleString('id-ID', { maximumFractionDigits: 3 }); };
            const isReadOnly = !!audited_at;
            const biayaJasa = it => Math.round((Number(it.actual_qty) || 0) * (Number(it.harga_beli) || 0));
            const labelDampak = it => it.service_type === 'in-house'
              ? '<span class="aud-hint-inhouse">in-house — tidak dijurnal</span>'
              : idr(biayaJasa(it));

            const rows = items.map((item, i) => {
              // ── Baris jasa ──────────────────────────────────────────────
              // Jasa tidak punya "selisih vs estimasi" — biayanya memang baru.
              // In-house sengaja tanpa dampak jurnal: sudah masuk payroll 5-2001.
              if (item.tipe === 'jasa') {
                const tag = '<span class="aud-tag aud-tag-jasa">JASA</span>';
                if (isReadOnly) {
                  return '<tr class="aud-row-add"><td>' + esc(item.material_nama) + tag + '</td>'
                    + '<td class="tdr u-text3">—</td>'
                    + '<td class="tdr">' + fq(item.actual_qty) + '</td>'
                    + '<td class="tdr">' + labelDampak(item) + '</td></tr>';
                }
                return '<tr class="aud-row-add">'
                  + '<td>' + tag
                  + '<input type="text" class="aud-inp aud-inp-wide" value="' + esc(item.material_nama) + '" placeholder="Nama jasa"'
                  + ' oninput="updateAuditField(' + i + ',&quot;material_nama&quot;,this.value)">'
                  + '<div class="u-mb6"></div>'
                  + '<select class="aud-sel" onchange="updateAuditField(' + i + ',&quot;service_type&quot;,this.value)">'
                  + '<option value="vendor"' + (item.service_type === 'vendor' ? ' selected' : '') + '>Vendor — dijurnal</option>'
                  + '<option value="in-house"' + (item.service_type === 'in-house' ? ' selected' : '') + '>In-house — tidak dijurnal</option>'
                  + '</select></td>'
                  + '<td class="tdr"><input type="number" step="any" min="0" class="aud-inp" value="' + (item.actual_qty || 0) + '"'
                  + ' oninput="updateAuditField(' + i + ',&quot;actual_qty&quot;,this.value)"></td>'
                  + '<td class="tdr"><input type="number" step="any" min="0" class="aud-inp aud-inp-harga" value="' + (item.harga_beli || 0) + '"'
                  + ' oninput="updateAuditField(' + i + ',&quot;harga_beli&quot;,this.value)"></td>'
                  + '<td class="tdr"><span id="audit-diff-' + i + '">' + labelDampak(item) + '</span>'
                  + '<button class="aud-del" title="Hapus baris" onclick="removeAuditRow(' + i + ')">&times;</button></td></tr>';
              }

              // ── Baris bahan ─────────────────────────────────────────────
              const diff = Number(item.estimated_qty) - Number(item.actual_qty);
              const diffStyle = Math.abs(diff) < 0.001 ? '' : diff > 0 ? 'color:var(--success)' : 'color:var(--danger)';
              const diffLabel = Math.abs(diff) < 0.001 ? '—'
                : diff > 0 ? '+' + fq(diff) + ' sisa' : fq(Math.abs(diff)) + ' kurang';
              const tagAdd = item.is_tambahan ? '<span class="aud-tag aud-tag-bahan">TAMBAHAN</span>' : '';
              const rowCls = item.is_tambahan ? ' class="aud-row-add"' : '';
              const namaCell = '<td>' + esc(item.material_nama) + ' <span class="u-text3">' + esc(item.satuan || '') + '</span>' + tagAdd + '</td>';

              if (isReadOnly) {
                return '<tr' + rowCls + '>' + namaCell
                  + '<td class="tdr">' + fq(item.estimated_qty) + '</td>'
                  + '<td class="tdr">' + fq(item.actual_qty) + '</td>'
                  + '<td class="tdr" style="' + diffStyle + '">' + diffLabel + '</td></tr>';
              }
              return '<tr' + rowCls + '>' + namaCell
                + '<td class="tdr">' + fq(item.estimated_qty) + '</td>'
                + '<td class="tdr"><input type="number" step="any" min="0" class="aud-inp" value="' + item.actual_qty + '" oninput="updateAuditItem(' + i + ', this.value)"></td>'
                + '<td class="tdr"><span class="u-text3">' + idr(Number(item.harga_beli) || 0) + '</span></td>'
                + '<td class="tdr" id="audit-diff-' + i + '" style="' + diffStyle + '">' + diffLabel
                + (item.is_tambahan ? '<button class="aud-del" title="Hapus baris" onclick="removeAuditRow(' + i + ')">&times;</button>' : '')
                + '</td></tr>';
            }).join('');

            const auditedInfo = isReadOnly
              ? '<div class="aud-note" style="color:var(--success);font-weight:600">Diaudit pada ' + new Date(audited_at).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) + '</div>'
              : '<div class="aud-note">Isi qty aktual yang dipakai. Biarkan sama jika sesuai estimasi.</div>';

            const addBar = isReadOnly ? '' :
              '<div class="aud-addbar">'
              + '<button class="btn btn-ghost aud-addbtn" onclick="addAuditBahan()">+ Tambah Bahan</button>'
              + '<button class="btn btn-ghost aud-addbtn" onclick="addAuditJasa()">+ Tambah Jasa</button>'
              + '</div>'
              + '<div class="aud-note">Untuk biaya yang tidak ada di komposisi awal — misal bahan rusak saat produksi atau jasa cutting ulang. '
              + 'Biaya naik, harga jual tidak berubah karena barang sudah terjual, jadi selisihnya menekan margin. '
              + 'Jasa <b>in-house</b> tidak dijurnal: biayanya sudah masuk payroll bulanan.</div>';

            const kolomHarga = '<th class="tdr">Harga</th>';
            document.getElementById('mo-audit-body').innerHTML =
              auditedInfo
              + (items.length
                ? '<div class="tw"><table class="u-t11"><thead><tr>'
                  + '<th>Material / Jasa</th>'
                  + '<th class="tdr">Estimasi</th>'
                  + '<th class="tdr">' + (isReadOnly ? 'Aktual' : 'Aktual (edit)') + '</th>'
                  + (isReadOnly ? '' : kolomHarga)
                  + '<th class="tdr">Selisih / Biaya</th>'
                  + '</tr></thead><tbody>' + rows + '</tbody></table></div>'
                : '<div class="aud-note">Tidak ada material teridentifikasi untuk order ini.</div>')
              + addBar;

            const footer = document.getElementById('mo-audit-footer');
            if (footer) footer.style.display = 'flex';
            if (isReadOnly) {
              footer.innerHTML = '<button class="btn btn-ghost" onclick="cModal(&quot;mo-material-audit&quot;)">Tutup</button>';
            } else {
              footer.innerHTML =
                '<button class="btn btn-ghost" onclick="cModal(&quot;mo-material-audit&quot;)">Batal</button>'
                + '<button class="btn btn-ghost" onclick="markAuditOk()">Tandai Sesuai</button>'
                + '<button class="btn btn-acc" onclick="submitAudit()">Simpan Audit</button>';
            }
          }

          // Bahan tambahan masuk dengan estimasi 0, sehingga seluruh qty aktual
          // terhitung sebagai "lebih pakai" → HPP naik, stok turun.
          function addAuditBahan() {
            const opts = _auditData?.material_options || [];
            if (!opts.length) { showToast('Daftar material kosong', 'err'); return; }
            const ketik = prompt('Cari bahan (minimal 3 huruf):');
            if (!ketik || ketik.trim().length < 3) return;
            const q = ketik.toLowerCase().trim();
            const cocok = opts.filter(o => (o.nama || '').toLowerCase().includes(q));
            if (!cocok.length) { showToast('Bahan tidak ditemukan: ' + ketik, 'err'); return; }
            if (cocok.length === 1) { _pushAuditBahan(cocok[0]); return; }
            const daftar = cocok.slice(0, 15).map((o, i) => (i + 1) + '. ' + o.nama).join('\n');
            const pick = parseInt(prompt('Ada ' + cocok.length + ' kecocokan, pilih nomor:\n\n' + daftar), 10) - 1;
            if (pick >= 0 && pick < cocok.length) _pushAuditBahan(cocok[pick]);
          }

          function _pushAuditBahan(mat) {
            if (_auditData.items.some(it => it.material_id === mat.id)) {
              showToast(mat.nama + ' sudah ada di daftar — ubah qty aktualnya saja', 'err');
              return;
            }
            _auditData.items.push({
              tipe: 'material',
              material_id: mat.id,
              material_nama: mat.nama,
              satuan: mat.unit || '',
              estimated_qty: 0,
              actual_qty: 0,
              harga_beli: Number(mat.harga_beli) || 0,
              is_tambahan: true,
            });
            renderAuditModal();
          }

          function addAuditJasa() {
            if (!_auditData) return;
            _auditData.items.push({
              tipe: 'jasa',
              material_id: null,
              material_nama: '',
              satuan: 'jasa',
              estimated_qty: 0,
              actual_qty: 1,
              harga_beli: 0,
              service_type: 'vendor',
              is_tambahan: true,
            });
            renderAuditModal();
          }

          function removeAuditRow(idx) {
            if (!_auditData?.items) return;
            _auditData.items.splice(idx, 1);
            renderAuditModal();
          }

          function updateAuditField(idx, field, val) {
            const item = _auditData?.items?.[idx];
            if (!item) return;
            const numeric = field === 'actual_qty' || field === 'harga_beli';
            item[field] = numeric ? (parseFloat(val) || 0) : val;

            // Render ulang penuh hanya saat service_type berubah (label dampak
            // ikut berubah). Untuk input teks/angka jangan re-render — fokus
            // ketikan akan hilang di tengah mengetik.
            if (field === 'service_type') { renderAuditModal(); return; }
            if (numeric) {
              const el = document.getElementById('audit-diff-' + idx);
              if (el) {
                el.innerHTML = item.service_type === 'in-house'
                  ? '<span class="aud-hint-inhouse">in-house — tidak dijurnal</span>'
                  : idr(Math.round((Number(item.actual_qty) || 0) * (Number(item.harga_beli) || 0)));
              }
            }
          }

          // Khusus baris bahan: qty aktual berubah → perbarui label selisih saja,
          // tanpa render ulang, supaya fokus input tidak lepas saat mengetik.
          function updateAuditItem(idx, val) {
            const item = _auditData?.items?.[idx];
            if (!item) return;
            item.actual_qty = parseFloat(val) || 0;
            const diff = Number(item.estimated_qty) - Number(item.actual_qty);
            const fq = v => { const n = Number(v) || 0; return n % 1 === 0 ? n.toLocaleString('id-ID') : n.toLocaleString('id-ID', { maximumFractionDigits: 3 }); };
            const el = document.getElementById('audit-diff-' + idx);
            if (!el) return;
            const hapusBtn = item.is_tambahan
              ? '<button class="aud-del" title="Hapus baris" onclick="removeAuditRow(' + idx + ')">&times;</button>'
              : '';
            if (Math.abs(diff) < 0.001) { el.innerHTML = '—' + hapusBtn; el.style.color = ''; }
            else if (diff > 0) { el.innerHTML = '+' + fq(diff) + ' sisa' + hapusBtn; el.style.color = 'var(--success)'; }
            else { el.innerHTML = fq(Math.abs(diff)) + ' kurang' + hapusBtn; el.style.color = 'var(--danger)'; }
          }

          async function submitAudit() {
            if (!_auditData || !_oj) return;
            try {
              const res = await api('POST', `/orders/${_oj.id}/material-audit`, { items: _auditData.items });
              _oj.material_audited_at = new Date().toISOString();
              cModal('mo-material-audit');
              renderOrdModal();
              // Jurnal yang gagal HARUS terlihat: stok sudah terlanjur bergerak,
              // jadi diam-diam sukses adalah kebohongan yang mahal.
              const gagal = Array.isArray(res.jurnal_gagal) ? res.jurnal_gagal : [];
              if (gagal.length) {
                showToast(`Audit tersimpan, tapi ${gagal.length} jurnal GAGAL: ${gagal.map(g => g.baris).join(', ')}`, 'err');
                console.error('[audit] jurnal gagal:', gagal);
              } else {
                showToast(`Audit disimpan — ${res.corrections || 0} koreksi dibuat`);
              }
            } catch (e) {
              showToast(e.message || 'Gagal simpan audit', 'err');
            }
          }

          async function markAuditOk() {
            if (!_oj) return;
            try {
              await api('POST', `/orders/${_oj.id}/material-audit/mark-ok`);
              _oj.material_audited_at = new Date().toISOString();
              cModal('mo-material-audit');
              renderOrdModal();
              showToast('Pemakaian material ditandai sesuai estimasi');
            } catch (e) {
              showToast(e.message || 'Gagal', 'err');
            }
          }
