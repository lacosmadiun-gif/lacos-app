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
            const fromTimeline = opts?.source === 'timeline';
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
            if (!ACCOUNTS.length) await loadAkun().catch(() => { });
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
              api('GET', `/orders/${id}/payments`),
              api('GET', `/orders/${id}/timeline`),
              fetch(WORKER_URL + `/orders/${id}/attachments`, {
                credentials: 'include',
                headers: authHeaders(),
              }).then(async (r) => {
                if (!r.ok) return [];
                const d = await r.json().catch(() => []);
                return Array.isArray(d) ? d : [];
              }),
              fetch(WORKER_URL + `/orders/${id}/documents?type=sph`, {
                credentials: 'include',
                headers: authHeaders(),
              }).then(async (r) => {
                if (!r.ok) return [];
                const d = await r.json().catch(() => []);
                return Array.isArray(d) ? d : [];
              }),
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
            renderOrdModal();
            oModal('mo-ord');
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
          async function renderOrdModal() {
            const o = _oj;
            const st = ORD_ST[o.status] || ORD_ST.draft;
            const isTimelineSnapshot = _ordSnapshot && _ordModalSource === 'timeline';
            document.getElementById('mo-ord')?.classList.toggle('timeline-card-mode', isTimelineSnapshot);
            const isCS = can('penjualan:view') || can('keuangan:view');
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
                auditBadge.style.color   = isAudited ? 'var(--green)'  : 'var(--orange)';
                auditBadge.style.background = isAudited ? 'rgba(16,185,129,.12)' : 'rgba(249,115,22,.12)';
                auditBadge.style.display = '';
              } else {
                auditBadge.style.display = 'none';
              }
            }
            // ── Computed values ──
            // Dibulatkan ke rupiah penuh di tiap langkah — hindari sisa desimal (mis. dari harga
            // satuan hasil hitung P×L) merembes ke form pembayaran yang tidak support desimal.
            const sub = Math.round(_ojItems.reduce((a, it) => a + it.qty * it.harga_satuan, 0));
            const discPct = o.diskon || 0;
            const discFlat = Number(o.diskon_flat) || 0;
            if (_ordDiscModeOrderId !== o.id) { _ordDiscMode = discFlat > 0 ? 'flat' : 'pct'; _ordDiscModeOrderId = o.id; }
            const discMode = _ordDiscMode;
            const discNom = discMode === 'flat' ? Math.round(Math.min(discFlat, sub)) : Math.round(sub * discPct / 100);
            const dpp = sub - discNom;
            const taxPpn = !!(o.tax_ppn);
            const taxPph = !!(o.tax_pph);
            const ppnRate = await (window.getGlobalPpnRate ? window.getGlobalPpnRate() : Promise.resolve(0.12));
            const ppnAmount = taxPpn ? Math.round(dpp * ppnRate) : 0;
            const pphAmount = taxPph ? Math.round(dpp * 0.02) : 0;
            const total = dpp + ppnAmount - pphAmount;
            const paid = _ojPays.reduce((a, p) => a + (Number(p.nominal) || 0), 0);
            const sisa = Math.round(total - paid);
            const pct = total > 0 ? Math.round(paid / total * 100) : 0;
            // ── Flags ──
            // 'negotiation' diperlakukan sama kayak 'draft' buat rail/editability — deal belum
            // final, harga/diskon/tipe order masih lumrah berubah selama proses nego jalan.
            const isDraftLikeStatus = (s) => s === 'draft' || s === 'negotiation';
            // Untuk draft/negotiation order: paksa isDraft=true, reset override kalau sempat keisi 'live'
            if (isDraftLikeStatus(o.status) && _ordViewOverride === 'live') _ordViewOverride = null;
            const isDraft = _ordViewOverride ? _ordViewOverride === 'draft' : isDraftLikeStatus(o.status);
            // ── Capability flags (eksplisit, dihitung sekali) ──
            // isReadOnly      : snapshot read-only (timeline/pembukuan) — tidak bisa apa-apa
            // canEditFields   : edit item/customer/tipe/tax/deadline — hanya draft & bukan snapshot
            // canManagePayment: catat/hapus pembayaran — semua order dari Penjualan (draft & live)
            const isReadOnly = _ordSnapshot;
            const canEditFields = !isReadOnly && isDraft;
            const canManagePayment = !isReadOnly;
            const lockOrdEdits = !canEditFields; // alias lama: gating khusus EDIT FIELD order
            // canEditItems: tambah/edit/hapus item — dibuka sepanjang fase desain, dikunci begitu
            // "Kirim File ke Produksi" (status jadi ready_for_production ke atas), karena setelah itu
            // BOM/qty dipakai buat potong stok & COGS.
            const ITEM_EDITABLE_STATUSES = ['draft', 'negotiation', 'confirmed', 'design_in_progress', 'design_review', 'revision_requested', 'design_approved'];
            const canEditItems = !isReadOnly && ITEM_EDITABLE_STATUSES.includes(o.status);
            const lockOrdItems = !canEditItems;
            const allowStatusAction = _ordModalSource !== 'pembukuan';
            const canManageAttachment = _ordModalSource !== 'pembukuan';
            const canEditCatatan = !lockOrdEdits || isTimelineSnapshot;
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
            let actLabel = '', actNext = '', actDisabled = false, actHint = '';
            let act2Label = '', act2Next = '', act2Kind = '';
            if (allowStatusAction) {
              const _effRole = (_userRole === 'admin') ? 'cs' : _userRole;
              const _ordRoleKey = (_effRole === 'cs' && o.order_type === 'direct') ? 'cs_direct' : _effRole;
              const roleMap = ORD_NEXT_MAP[_ordRoleKey] || {};
              const nxt = roleMap[o.status];
              if (nxt) {
                actLabel = nxt.label;
                actNext = nxt.next;
                if (nxt.next === 'confirmed' || nxt.next === 'negotiation') {
                  const hasCust = o.customer_nama && o.customer_nama.trim();
                  const hasItems = _ojItems.length > 0;
                  if (!hasCust || !hasItems) { actDisabled = true; actHint = !hasCust ? 'Isi nama pelanggan dulu' : 'Tambah minimal 1 item dulu'; }
                }
              }
              if (hasPermission('penjualan') && o.status === 'design_review') {
                act2Label = 'Minta Revisi';
                act2Kind = 'revision';
              } else if (hasPermission('penjualan') && o.status === 'handover_pending') {
                act2Label = 'Jadwalkan Pasang';
                act2Next = 'installation_scheduled';
                act2Kind = 'status';
              }
            }
            // ── Danger action ──
            const dangerActionHtml = canShowDangerAction && CAN_CANCEL.includes(o.status)
              ? `<div style="border:1px solid rgba(232,41,58,.24);background:rgba(232,41,58,.07);border-radius: var(--r-sm);padding:10px 12px;margin-top:4px">
                  <div style="display:flex;align-items:center;justify-content:space-between;gap:12px">
                    <div style="min-width:0">
                      <div class="od-section-title" style="margin:0 0 3px;color:var(--accent2)">Area Risiko</div>
                      <div style="font-size:11px;color:var(--text2);line-height:1.45">Batalkan hanya jika order memang tidak lanjut. Sistem akan menolak jika stok produksi sudah dipotong.</div>
                    </div>
                    <button class="btn btn-danger btn-sm" style="flex-shrink:0" onclick="cancelOrder()">Batalkan</button>
                  </div>
                </div>`
              : canShowDangerAction && (o.status === 'done' || o.status === 'cancelled')
                ? `<div style="border:1px solid rgba(232,41,58,.24);background:rgba(232,41,58,.07);border-radius: var(--r-sm);padding:10px 12px;margin-top:4px">
                    <div style="display:flex;align-items:center;justify-content:space-between;gap:12px">
                      <div style="min-width:0">
                        <div class="od-section-title" style="margin:0 0 3px;color:var(--accent2)">Area Risiko</div>
                        <div style="font-size:11px;color:var(--text2);line-height:1.45">Hapus order hanya untuk koreksi data. Sistem akan menolak jika stok produksi sudah dipotong.</div>
                      </div>
                      <button class="btn btn-danger btn-sm" style="flex-shrink:0" onclick="delOrder()">Hapus</button>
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
            const _dimGrid   = `minmax(0,1fr) 48px 48px 44px 44px ${showFinanceValues ? `90px ${_showFinanceInfo ? '90px ' : ''}` : ''}30px`;
            const _plainGrid = `minmax(0,1fr) 44px 44px ${showFinanceValues ? `90px ${_showFinanceInfo ? '90px ' : ''}` : ''}30px`;
            // ── Item rows ──
            const itemRows = _ojItems.map((it) => {
              const itDim = !!(it.panjang && it.lebar);
              const grid = _hasDim ? _dimGrid : _plainGrid;
              if (it.id === _editItemId && !lockOrdItems) {
                const saveSvg = `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"><path d="M20 6 9 17l-5-5"/></svg>`;
                return `<div class="od-item-row" style="grid-template-columns:${_hasDim ? _dimGrid : _plainGrid}">
                  <span style="display:flex;align-items:center;gap:4px;min-width:0;overflow:hidden">
                    <span style="font-size:12px;overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;flex:1">${esc(it.nama)}<span style="font-size:9px;color:var(--text3);margin-left:5px;text-transform:capitalize">${it.tipe}</span></span>
                    <button class="btn-icon" style="flex-shrink:0;width:18px;height:18px;color:var(--text3);font-size:15px;line-height:1" onclick="cancelEditOrdItem()" title="Batal">×</button>
                  </span>
                  ${_hasDim ? (itDim ? `<input type="number" id="ei-p-${it.id}" value="${it.panjang || ''}" min="0" step="any" class="inp" style="padding:3px 4px;font-size:11px;text-align:center;width:100%;box-sizing:border-box"><input type="number" id="ei-l-${it.id}" value="${it.lebar || ''}" min="0" step="any" class="inp" style="padding:3px 4px;font-size:11px;text-align:center;width:100%;box-sizing:border-box">` : `<span style="font-size:11px;color:var(--text3);text-align:center">—</span><span style="font-size:11px;color:var(--text3);text-align:center">—</span>`) : ''}
                  <input type="number" id="ei-qty-${it.id}" value="${itDim ? (it.jumlah || 1) : it.qty}" min="0.01" step="any" class="inp" style="padding:3px 4px;font-size:12px;text-align:center;width:100%;box-sizing:border-box">
                  <span style="font-size:10px;color:var(--text3);text-align:center;align-self:center">${esc(itDim ? 'pcs' : (it.satuan || (it.tipe === 'material' ? (M.find(m => String(m.id) === String(it.ref_id))?.u || 'pcs') : 'pcs')))}</span>
                  ${showFinanceValues ? `<input type="number" id="ei-harga-${it.id}" value="${it.harga_satuan}" min="0" step="1" class="inp" style="padding:3px 4px;font-size:12px;text-align:right;width:100%;box-sizing:border-box">` : ''}
                  ${showFinanceValues && _showFinanceInfo ? `<span style="text-align:right;font-size:11px;color:var(--text3);align-self:center">${it.hpp ? idr(computeItemHppAmt(it)) : '—'}</span>` : ''}
                  <button class="btn btn-sm btn-acc" style="padding:0;width:24px;height:24px;display:flex;align-items:center;justify-content:center;margin:auto" onclick="saveEditOrdItem('${it.id}')" title="Simpan">${saveSvg}</button>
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
                ? `<span style="font-size:9px;background:${_jasaSvcType === 'vendor' ? 'rgba(59,130,246,.15)' : 'rgba(16,185,129,.12)'};color:${_jasaSvcType === 'vendor' ? 'var(--blue)' : 'var(--green)'};padding:1px 5px;border-radius:3px;margin-left:4px;font-weight:600">${_jasaSvcType === 'vendor' ? 'Jasa Vendor' : 'Jasa In-House'}</span>`
                : '';
              return `<div class="od-item-row" style="grid-template-columns:${grid}">
                <span style="overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;min-width:0" title="${esc(it.nama)}">${esc(it.nama)}<span style="font-size:9px;color:var(--text3);margin-left:5px;text-transform:capitalize">${it.tipe}</span>${_jasaBadge}</span>
                ${_hasDim ? `<span style="text-align:center;font-size:11px">${itDim ? it.panjang : '—'}</span><span style="text-align:center;font-size:11px">${itDim ? it.lebar : '—'}</span>` : ''}
                <span style="text-align:center">${qtyVal}</span>
                <span style="text-align:center;font-size:10px;color:var(--text3)">${esc(unitVal)}</span>
                ${showFinanceValues ? `<span style="text-align:right;font-weight:600">${idr(it.qty * it.harga_satuan)}</span>` : ''}
                ${showFinanceValues && _showFinanceInfo ? `<span style="text-align:right;font-size:11px;color:var(--text3)">${hppAmt > 0 ? idr(hppAmt) : '—'}${margin !== null ? `<span style="font-size:9px;margin-left:4px;color:var(--success-bright)">${margin}%</span>` : ''}</span>` : ''}
                <button class="dot-btn" style="width:24px;height:24px;display:${lockOrdItems ? 'none' : 'block'}" onclick="ctxOrdItem(event,'${it.id}')">${dotS}</button>
              </div>`;
            }).join('');
            // ── Pay rows ──
            const payRows = _ojPays.map(p => {
              const tipeLabel = p.tipe === 'dp' && p.nomor_seq ? `DP #${p.nomor_seq}` : p.tipe;
              return `<div class="od-pay-row">
                <span style="font-size:10px;font-weight:700;text-transform:uppercase;color:var(--text3);min-width:72px">${tipeLabel}</span>
                <span style="flex:1;font-weight:500">${idr(p.nominal)}</span>
                <span style="font-size:10px;color:var(--text3)">${new Date(p.created_at).toLocaleDateString('id-ID')}</span>
                <button class="btn-icon" onclick="delOrdPay('${p.id}')" style="display:${canManagePayment ? 'block' : 'none'}">${xS}</button>
              </div>`;
            }).join('');
            // ── Summary HTML (for rail) ──
            const hasTax = taxPpn || taxPph;
            const showTaxSection = _ordTaxMode && (!lockOrdEdits || hasTax);
            const _taxPill = (field, label, active) => `<button onclick="saveOrdTax('${field}',${!active})" style="background:${active ? 'var(--info)' : 'var(--card2)'};border:1px solid ${active ? 'var(--info)' : 'var(--border2)'};color:${active ? '#fff' : 'var(--text2)'};border-radius:6px;padding:3px 9px;font-size:11px;font-weight:600;font-family:var(--font);cursor:pointer;line-height:1.4">${label}</button>`;
            const taxRowsHtml = !showTaxSection ? '' : !lockOrdEdits
              ? `<div class="od-sum-row" style="color:var(--text3)"><span>DPP</span><span>${idr(dpp)}</span></div><div class="od-sum-row"><span>${_taxPill('tax_ppn', 'PPN ' + (ppnRate*100) + '%', taxPpn)}</span><span style="color:var(--info)">${taxPpn ? '+' + idr(ppnAmount) : '—'}</span></div><div class="od-sum-row"><span>${_taxPill('tax_pph', 'PPh 23 2%', taxPph)}</span><span style="color:var(--danger-soft)">${taxPph ? '-' + idr(pphAmount) : '—'}</span></div>`
              : `<div class="od-sum-row" style="color:var(--text3)"><span>DPP</span><span>${idr(dpp)}</span></div>${taxPpn ? `<div class="od-sum-row"><span style="color:var(--text2)">PPN ${ppnRate*100}%</span><span style="color:var(--info)">+${idr(ppnAmount)}</span></div>` : ''}${taxPph ? `<div class="od-sum-row"><span style="color:var(--text2)">PPh 23 2%</span><span style="color:var(--danger-soft)">-${idr(pphAmount)}</span></div>` : ''}`;
            const summaryRowsHtml = `
              <div class="od-sum-row"><span>Subtotal</span><span>${idr(sub)}</span></div>
              ${!lockOrdEdits ? `<div class="od-sum-row"><span style="display:flex;align-items:center;gap:5px;color:var(--text2)">Diskon<span style="display:inline-flex;border:1px solid var(--border2);border-radius:4px;overflow:hidden"><button onclick="ordDiscMode('pct')" style="background:${discMode==='pct'?'var(--acc)':'var(--card2)'};color:${discMode==='pct'?'#fff':'var(--text3)'};border:none;padding:2px 7px;font-size:10px;font-weight:700;cursor:pointer;font-family:var(--font)">%</button><button onclick="ordDiscMode('flat')" style="background:${discMode==='flat'?'var(--acc)':'var(--card2)'};color:${discMode==='flat'?'#fff':'var(--text3)'};border:none;padding:2px 7px;font-size:10px;font-weight:700;cursor:pointer;font-family:var(--font)">Rp</button></span><input id="ord-disc-input" type="number" min="0" ${discMode==='pct'?'max="100" ':''}step="any" value="${discMode==='flat'?(discFlat||''):(discPct||'')}" class="spn" style="width:${discMode==='flat'?'80':'44'}px;padding:2px 5px;font-size:11px;text-align:right;border:1px solid var(--border2);border-radius:4px;background:var(--card2);color:var(--text);font-family:var(--font)">${discMode==='pct'?'%':''}</span><span style="color:var(--danger-soft)">${discNom > 0 ? '-' + idr(discNom) : '—'}</span></div>` : discNom > 0 ? `<div class="od-sum-row"><span style="color:var(--text2)">Diskon ${discMode==='flat'?idr(discFlat):'('+discPct+'%)'}</span><span style="color:var(--danger-soft)">-${idr(discNom)}</span></div>` : ''}
              ${taxRowsHtml}
              <div class="od-sum-row" style="font-weight:700;font-size:14px;border-top:1px solid var(--border);padding-top:6px;margin-top:4px"><span>Total</span><span>${idr(total)}</span></div>
              <div class="od-sum-row" style="margin-top:8px"><span style="color:var(--text3)">Terbayar</span><span style="color:var(--success-bright)">${idr(paid)}</span></div>
              <div class="od-sum-row"><span style="font-weight:600">Sisa</span><span style="font-weight:700;color:${sisaColor}">${sisaLabel}</span></div>`;
            const finInfoHtml = showFinanceValues && _showFinanceInfo && totalHpp > 0 ? `
              <div style="border-top:1px solid var(--border);margin-top:6px;padding-top:6px">
                <div class="od-sum-row"><span style="color:var(--text3);font-size:11px">Total HPP</span><span style="font-size:12px;color:var(--text3)">${idr(totalHpp)}</span></div>
                <div class="od-sum-row"><span style="font-size:12px;font-weight:700;color:var(--success-bright)">Estimasi Profit</span><span style="font-size:13px;font-weight:700;color:var(--success-bright)">${idr(total - totalHpp)}</span></div>
                <div class="od-sum-row"><span style="font-size:10px;color:var(--text3)">Margin</span><span style="font-size:11px;color:var(--success-bright)">${sub > 0 ? Math.round((1 - totalHpp / sub) * 100) : 0}%</span></div>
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
            const payFormHtml = (showFinanceValues && canManagePayment && sisa > 0) ? `
              <div>
                <div class="od-section-title" style="margin-bottom:6px">Catat Pembayaran</div>
                ${_payTipeHtml}
                <div style="display:flex;gap:6px;align-items:center;margin:6px 0">
                  <input class="inp spn" id="pay-nom" type="text" inputmode="numeric" placeholder="Nominal..." autocomplete="off" style="flex:1;box-sizing:border-box" oninput="this.value=fmtNomInput(this.value)">
                  <button class="btn btn-ghost btn-sm" onclick="fillPayNominal(${sisa})" style="flex-shrink:0;font-size:11px;padding:0 8px;height:33px;white-space:nowrap">Isi Sisa</button>
                  <button class="btn btn-acc btn-sm" onclick="addOrdPay()" style="flex-shrink:0;width:33px;height:33px;padding:0;display:flex;align-items:center;justify-content:center" title="Catat"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M20 6 9 17l-5-5"/></svg></button>
                </div>
                ${_cselHtml('pay-account-sel', [{val:'',label:'— Pilih akun —'}, ...ACCOUNTS.map(a => ({val:a.id,label:`${esc(a.nama)} (${a.tipe})`}))], '', 'font-size:11px')}
              </div>` : '';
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
              const dDone = ['design_approved', 'ready_for_production', 'in_production', 'production_done', 'handover_pending', 'picked_up', 'installation_scheduled', 'installation_done', 'done'].includes(ordSt);
              const pDone = ['production_done', 'handover_pending', 'picked_up', 'installation_scheduled', 'installation_done', 'done'].includes(ordSt);
              const dAct  = ['confirmed', 'design_in_progress', 'design_review', 'revision_requested'].includes(ordSt);
              const pAct  = ['design_approved', 'ready_for_production', 'in_production'].includes(ordSt);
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
              ? `<div class="od-check-add"><input class="inp" id="ck-new-input" placeholder="Tambah checklist..." style="margin:0;flex:1;font-size:12px;padding:6px 10px" onkeydown="if(event.key==='Enter'){addChecklistItem('${o.id}');event.preventDefault()}"><button class="btn btn-sm btn-ghost" onclick="addChecklistItem('${o.id}')" style="width:32px;padding:0;display:flex;align-items:center;justify-content:center;flex-shrink:0" title="Tambah"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M5 12h14"/><path d="M12 5v14"/></svg></button></div>`
              : '';
            // ── Riwayat ──
            const riwayatHtml = _ojTimeline.length ? _ojTimeline.map(t => {
              const isRevisi = t.status_to === 'revision_requested';
              const dot = isRevisi ? 'var(--warning)' : 'var(--success-bright)';
              const at = new Date(t.created_at).toLocaleString('id-ID', {day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit'});
              return `<div style="padding:5px 0;border-bottom:1px solid var(--border)">
                <div style="display:flex;align-items:center;gap:8px;min-width:0">
                  <span style="width:7px;height:7px;border-radius:50%;background:${dot};flex-shrink:0"></span>
                  <span style="font-size:11px;font-weight:600;flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(t.action||'Update')}</span>
                  <span style="font-size:10px;color:var(--text3);padding:1px 6px;border-radius:10px;background:var(--card2);border:1px solid var(--border);white-space:nowrap">${esc(stLabel(t.status_from))}</span>
                  <span style="font-size:10px;color:var(--text3);flex-shrink:0">→</span>
                  <span style="font-size:10px;color:${isRevisi?'var(--warning)':'var(--success-bright)'};padding:1px 6px;border-radius:10px;background:rgba(52,211,153,.1);border:1px solid var(--border);white-space:nowrap">${esc(stLabel(t.status_to))}</span>
                </div>
                <div style="margin-left:15px;font-size:10px;color:var(--text3);margin-top:2px">${esc(t.user_nama||'—')} · ${esc(at)}${t.catatan?` · <span style="color:var(--warning)">${esc(t.catatan)}</span>`:''}</div>
              </div>`;
            }).join('') : `<div style="color:var(--text3);font-size:12px;padding:4px 0">Belum ada riwayat</div>`;
            // ── Rail footer buttons ──
            const hintHtml = actHint
              ? `<div id="mo-ord-hint" style="font-size:10px;color:var(--warning)">${actHint}</div>`
              : '<div id="mo-ord-hint" style="display:none"></div>';
            const actBtnHtml = actLabel
              ? `<button id="mo-ord-act" class="btn btn-acc btn-lg btn-block" ${actDisabled ? 'disabled style="opacity:.5;cursor:not-allowed"' : `onclick="advOrdStatus('${actNext}')"`}>${actLabel}</button>` : '';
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
                  <div class="od-section-title" style="margin:0">Dokumen</div>
                  <div style="font-size:10px;color:var(--text3);white-space:nowrap">${sphDocHintHtml}</div>
                </div>
                <div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px">
                  <button id="mo-ord-sph-btn" class="btn btn-outline" onclick="printSPH()" style="${docBtnStyle}">${printSvg}<span>SPH</span></button>
                  <button id="mo-ord-spk-btn" class="btn btn-outline" ${spkBtnAttrs}>${printSvg}<span>SPK</span></button>
                  <button id="mo-ord-nota-btn" class="btn btn-outline" onclick="printNota()" style="${docBtnStyle}">${printSvg}<span>Nota</span></button>
                </div>
              </div>` : '';
            const leftBtnHtml = _backToPembukuan
              ? `<button id="mo-ord-left-btn" class="btn btn-outline btn-block" onclick="closeOrdModal()">Kembali</button>` : '';
            const _hasFooterContent = !!(actBtnHtml || act2BtnHtml || docActionsHtml || leftBtnHtml);
            const railFooterHtml = _hasFooterContent ? `
              <div class="od-rail-footer od-rail-card">
                ${hintHtml}${actBtnHtml}${act2BtnHtml}${docActionsHtml}${leftBtnHtml}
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
                  <div style="min-width:0">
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
                    <span class="od-section-title" style="margin:0">Pelanggan</span>
                    ${o.revision_count > 0 ? `<span style="font-size:10px;padding:1px 6px;border-radius:10px;background:var(--warning-dim);color:var(--warning)">Revisi ${o.revision_count}×</span>` : ''}
                  </div>
                  <span style="font-size:10px;color:var(--text3)">${createdTxt}</span>
                </div>
                <div style="display:flex;flex-direction:column;gap:8px">
                  <div style="display:grid;grid-template-columns:1.4fr 1fr;gap:8px">
                    <div style="position:relative">
                      <input class="inp" id="ord-cust-inp" value="${esc(o.customer_nama || '')}" placeholder="Nama pelanggan..."
                        oninput="ordCustSearch(this.value)" onfocus="ordCustSearch(this.value)"
                        onblur="setTimeout(()=>{ordCustHide();saveOrdCustomer(document.getElementById('ord-cust-inp')?.value||'');},200)" autocomplete="off" style="width:100%;box-sizing:border-box" ${lockOrdEdits ? 'disabled' : ''}>
                      <div id="ord-cust-list" class="mc-dd" style="display:none;position:absolute;top:calc(100% + 4px);left:0;right:0;z-index:var(--z-popover);max-height:180px;overflow-y:auto"></div>
                    </div>
                    <input class="inp" id="ord-telp-inp" type="tel" value="${esc(o.customer_telp || '')}" placeholder="No. telepon"
                      onblur="saveOrdTelp(this.value)" style="width:100%;box-sizing:border-box" ${lockOrdEdits ? 'disabled' : ''}>
                  </div>
                  <input class="inp" id="ord-email-inp" type="email" value="${esc(o.customer_email || '')}" placeholder="Email"
                    onblur="saveOrdEmail(this.value)" style="width:100%;box-sizing:border-box" ${lockOrdEdits ? 'disabled' : ''}>
                  <div class="od-deadline-field">
                    <label class="lbl">Tentukan Deadline</label>
                    <div class="od-deadline-controls">
                      <div class="dp-wrap" id="ord-deadline-inp-wrap" style="display:block"><div class="dp-trigger" id="ord-deadline-inp-trigger" onclick="dpToggle('ord-deadline-inp')" style="width:100%;${lockOrdEdits?'opacity:.5;pointer-events:none':''}"><svg class="dp-ico" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 2v4"/><path d="M16 2v4"/><rect width="18" height="18" x="3" y="4" rx="2"/><path d="M3 10h18"/></svg><span class="dp-val${o.deadline?'':' ph'}" id="ord-deadline-inp-label">${o.deadline?_dpFmtDisp(o.deadline):'Pilih tanggal'}</span></div><input type="hidden" id="ord-deadline-inp" value="${esc(o.deadline||'')}"></div>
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
                <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:8px">
                  <div class="od-seg" style="flex:1">
                    <button class="${curType === 'design_prod' ? 'on' : ''}" onclick="saveOrdType('design_prod')" ${ordTypeDisabled}>Produksi<small>Full timeline</small></button>
                    <button class="${curType === 'direct' ? 'on' : ''}" onclick="saveOrdType('direct')" ${ordTypeDisabled}>Direct<small>Langsung selesai</small></button>
                  </div>
                  <div class="od-deadline-controls" style="flex-shrink:0;width:260px">
                    <div class="dp-wrap" id="ord-deadline-inp-wrap" style="display:block"><div class="dp-trigger" id="ord-deadline-inp-trigger" onclick="dpToggle('ord-deadline-inp')" style="width:100%;${lockOrdEdits?'opacity:.5;pointer-events:none':''}"><svg class="dp-ico" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 2v4"/><path d="M16 2v4"/><rect width="18" height="18" x="3" y="4" rx="2"/><path d="M3 10h18"/></svg><span class="dp-val${o.deadline?'':' ph'}" id="ord-deadline-inp-label">${o.deadline?_dpFmtDisp(o.deadline):'Pilih tanggal'}</span></div><input type="hidden" id="ord-deadline-inp" value="${esc(o.deadline||'')}"></div>
                    <div class="ord-time-wrap" id="ord-deadline-time-wrap">
                      <svg class="ord-time-ico" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/></svg>
                      <button type="button" class="ord-time-trigger${deadlineTime ? '' : ' ph'}" id="ord-deadline-time-trigger" onclick="ordTimeToggle(event)" ${lockOrdEdits ? 'disabled' : ''}><span id="ord-deadline-time-label">${esc(deadlineTime || 'Pilih jam')}</span></button>
                      <input type="hidden" id="ord-deadline-time-inp" value="${esc(deadlineTime)}">
                    </div>
                  </div>
                </div>
                <div style="display:grid;grid-template-columns:1.4fr 1fr 1fr;gap:8px;margin-bottom:6px">
                  <div style="position:relative">
                    <input class="inp" id="ord-cust-inp" value="${esc(o.customer_nama || '')}" placeholder="Nama pelanggan..."
                      oninput="ordCustSearch(this.value)" onfocus="ordCustSearch(this.value)"
                      onblur="setTimeout(()=>{ordCustHide();saveOrdCustomer(document.getElementById('ord-cust-inp')?.value||'');},200)" autocomplete="off" style="width:100%;box-sizing:border-box" ${lockOrdEdits ? 'disabled' : ''}>
                    <div id="ord-cust-list" class="mc-dd" style="display:none;position:absolute;top:calc(100% + 4px);left:0;right:0;z-index:var(--z-popover);max-height:180px;overflow-y:auto"></div>
                  </div>
                  <input class="inp" id="ord-telp-inp" type="tel" value="${esc(o.customer_telp || '')}" placeholder="No. telepon"
                    onblur="saveOrdTelp(this.value)" style="width:100%;box-sizing:border-box" ${lockOrdEdits ? 'disabled' : ''}>
                  <input class="inp" id="ord-email-inp" type="email" value="${esc(o.customer_email || '')}" placeholder="Email"
                    onblur="saveOrdEmail(this.value)" style="width:100%;box-sizing:border-box" ${lockOrdEdits ? 'disabled' : ''}>
                </div>
                <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;">
                  ${o.revision_count > 0 ? `<span style="font-size:10px;padding:1px 6px;border-radius:10px;background:var(--warning-dim);color:var(--warning)">Revisi ${o.revision_count}×</span>` : '<span></span>'}
                  <span style="font-size:10px;color:var(--text3)">${createdTxt}</span>
                </div>
              </div>`;
            // ══ BUILD LEFT SIDE (main) ══
            // Opsi D — panel "Lengkapi order ini". Order dibuat lewat POST kosong duluan
            // (orders-create.js), jadi draft baru selalu tampil melompong. Panel ini menyebut
            // apa yang kurang. Sengaja BUKAN wizard bernomor: syaratnya boleh diisi urutan
            // bebas, jadi penandanya centang — nomor akan menyiratkan urutan wajib yang tidak ada.
            const setupNeeds = [
              { key: 'pelanggan', label: 'Pelanggan', ok: !!(o.customer_id || (o.customer_nama || '').trim()), val: (o.customer_nama || '').trim() || 'Belum dipilih' },
              { key: 'item', label: 'Item', ok: _ojItems.length > 0, val: _ojItems.length ? `${_ojItems.length} item` : 'Belum ada' },
              { key: 'deadline', label: 'Deadline', ok: !!o.deadline, val: o.deadline ? deadlineTxt : 'Belum diisi' },
            ];
            const setupDone = setupNeeds.every(n => n.ok);
            const setupPanelHtml = (isDraft && !isReadOnly && !setupDone) ? `
              <div class="od-setup">
                <div class="od-setup-t">Lengkapi order ini</div>
                <div class="od-setup-s">Dibutuhkan sebelum order bisa dikonfirmasi. Urutan bebas.</div>
                <div class="od-setup-steps">
                  ${setupNeeds.map(n => `
                    <div class="od-setup-step${n.ok ? ' done' : ''}">
                      <span class="od-setup-box">${n.ok ? '✓' : ''}</span>
                      <span style="min-width:0">
                        <span class="od-setup-l">${n.label}</span>
                        <span class="od-setup-v">${esc(n.val)}</span>
                      </span>
                    </div>`).join('')}
                </div>
              </div>` : '';
            const catatanHtml = (canEditCatatan || o.catatan) ? `
              <div class="od-section ${isTimelineSnapshot ? 'od-card-section' : ''}">
                <div class="od-section-title">${isTimelineSnapshot ? 'Deskripsi' : 'Catatan'}</div>
                ${canEditCatatan
                  ? `<div class="ord-cat-quill"><div id="ord-cat-editor-wrap"></div></div>`
                  : `<div style="font-size:13px;color:${o.catatan ? 'var(--text)' : 'var(--text3)'};line-height:1.5">${mdLite(o.catatan)}</div>`
                }
              </div>` : '';
            const checklistMainHtml = !isDraft ? `
              <div class="od-section ${isTimelineSnapshot ? 'od-card-section' : ''}">
                <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:${_taskCount > 0 ? '6px' : '8px'}">
                  <div class="od-section-title" style="margin:0">Checklist</div>
                  ${_taskCount > 0 ? `<span style="font-size:11px;font-weight:700;color:var(--text3)">${_doneCount}/${_taskCount}</span>` : ''}
                </div>
                ${_taskCount > 0 ? `<div class="od-paybar-slim" style="margin-bottom:8px"><div class="od-paybar-slim-fill" style="width:${Math.round(_doneCount / _taskCount * 100)}%"></div></div>` : ''}
                <div class="od-check-list">${checklistItemsHtml}</div>
                ${checklistFormHtml}
              </div>` : '';
            const timelineActivityHtml = isTimelineSnapshot ? `
              <div class="od-section od-card-section od-card-activity">
                <div class="od-card-section-head">
                  <div class="od-section-title" style="margin:0">Aktivitas</div>
                  <span>${_ojTimeline.length} aktivitas</span>
                </div>
                ${riwayatHtml}
              </div>` : '';
            const itemSectionHtml = `
              <div class="od-section ${isTimelineSnapshot ? 'od-card-section' : ''}">
                <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:6px">
                  <span class="od-section-title" style="margin:0">Item (${_ojItems.length})</span>
                  ${!lockOrdItems ? `<div class="od-seg mini">
                    <button id="oi-tp-produk" class="${_oiTipe==='produk'?'on':''}" onclick="setOiTipe('produk')">Produk</button>
                    <button id="oi-tp-material" class="${_oiTipe==='material'?'on':''}" onclick="setOiTipe('material')">Material</button>
                  </div>` : ''}
                </div>
                ${!lockOrdItems ? `<div>
                  <div style="display:flex;gap:6px;align-items:center;margin-bottom:6px">
                    <div style="flex:1;min-width:0;position:relative">
                      <input class="inp" id="oi-search" placeholder="Pilih produk..." oninput="oiSearch(this.value)" onfocus="oiSearch(this.value)" onblur="setTimeout(oiHideList,150)" autocomplete="off" style="width:100%;box-sizing:border-box">
                      <div id="oi-list" class="mc-dd" style="display:none;position:absolute;top:calc(100% + 4px);left:0;right:0;z-index:var(--z-popover);max-height:200px;overflow-y:auto"></div>
                    </div>
                    <input class="inp spn" id="oi-qty" type="number" min="0.001" step="any" value="1" style="width:56px;flex-shrink:0;box-sizing:border-box">
                    <div id="oi-harga-disp" style="min-width:80px;padding:8px 10px;background:var(--card2);border:1px solid var(--border2);border-radius: var(--r-sm);font-size:12px;text-align:right;color:var(--text2);flex-shrink:0;white-space:nowrap">—</div>
                    <button class="btn btn-acc btn-sm" onclick="addOrdItem()" style="flex-shrink:0;width:33px;height:33px;padding:0;display:flex;align-items:center;justify-content:center" title="Tambah"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M5 12h14"/><path d="M12 5v14"/></svg></button>
                  </div>
                  <div id="oi-satuan-wrap" style="display:none;gap:6px;align-items:center;margin-bottom:6px">
                    <span style="font-size:11px;color:var(--text3);flex-shrink:0;min-width:44px">Satuan:</span>
                    <select id="oi-satuan" class="inp" style="font-size:12px;padding:5px 8px;flex:1;cursor:pointer" onchange="oiSatuanChange(this)"></select>
                    <span id="oi-harga-per-sat" style="font-size:10px;color:var(--text3);white-space:nowrap"></span>
                  </div>
                  <div id="oi-dimension-wrap" style="display:none;gap:6px;align-items:center;margin-bottom:6px">
                    <span style="font-size:11px;color:var(--text3);flex-shrink:0;min-width:44px">P × L:</span>
                    <input type="number" id="oi-dim-p" class="inp spn" placeholder="Panjang" min="0" step="any" style="flex:1;box-sizing:border-box" oninput="oiCalcDim()">
                    <span style="font-size:13px;color:var(--text3);flex-shrink:0">×</span>
                    <input type="number" id="oi-dim-l" class="inp spn" placeholder="Lebar" min="0" step="any" style="flex:1;box-sizing:border-box" oninput="oiCalcDim()">
                    <span style="font-size:13px;color:var(--text3);flex-shrink:0">×</span>
                    <input type="number" id="oi-dim-n" class="inp spn" placeholder="Jml" min="1" step="1" value="1" style="width:44px;flex-shrink:0;box-sizing:border-box" oninput="oiCalcDim()">
                    <span id="oi-dim-result" style="font-size:10px;color:var(--text3);white-space:nowrap;flex-shrink:0;min-width:60px"></span>
                  </div>
                </div>` : ''}
                ${_ojItems.length
                  ? `<div class="od-item-row" style="grid-template-columns:${_hasDim ? _dimGrid : _plainGrid};font-size:10px;font-weight:700;color:var(--text3);text-transform:uppercase;letter-spacing:.3px;border-bottom:1px solid var(--border)"><span>Nama</span>${_hasDim ? '<span style="text-align:center">P</span><span style="text-align:center">L</span>' : ''}<span style="text-align:center">Qty</span><span style="text-align:center">Unit</span>${showFinanceValues ? '<span style="text-align:right">Subtotal</span>' : ''}${showFinanceValues && _showFinanceInfo ? '<span style="text-align:right">HPP</span>' : ''}<span></span></div>${itemRows}`
                  : `<div style="color:var(--text3);font-size:12px;padding:6px 0">${lockOrdItems ? 'Tidak ada item' : 'Belum ada item — tambah di atas'}</div>`}
              </div>`;
            // Berkas. Di mode timeline dipakai galeri (thumbnail besar) karena brief kerja
            // dimulai dari melihat gambar, bukan dari membaca nama file.
            const _attDropHtml = `<div id="ord-att-drop" class="att-drop" onclick="pickOrdAttachment()" ondragover="event.preventDefault();this.classList.add('over')" ondragleave="this.classList.remove('over')" ondrop="onOrdAttDrop(event)"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12"/><path d="m17 8-5-5-5 5"/><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/></svg><span class="att-drop-lbl">Klik, seret, atau paste (Ctrl+V) ke sini</span><span class="att-drop-sub">Semua format · gambar bisa langsung paste dari clipboard</span></div>`;
            const _attInputHtml = '<input type="file" id="ord-att-file" style="display:none" multiple onchange="onOrdAttachmentPicked(event)">';
            const berkasHtml = isTimelineSnapshot
              // Timeline: galeri memimpin, dropzone menyusul di kartu yang sama. Brief kerja
              // dibaca dari gambarnya, jadi kotak unggah tidak boleh mendahului isi.
              ? `<div class="od-section od-card-section">
                  <div class="od-card-section-head"><div class="od-section-title" style="margin:0">Berkas</div><span>${_ojAttachments.length} file</span></div>
                  ${_attInputHtml}
                  ${_renderOrdAttGallery()}
                  ${canManageAttachment ? `<div style="margin-top:10px">${_attDropHtml}</div>` : ''}
                  <div id="ord-att-list" style="display:none"></div>
                </div>`
              : `<div class="od-section">
                  <div class="od-section-title">Lampiran</div>
                  ${_attInputHtml}
                  ${canManageAttachment ? _attDropHtml : ''}
                </div>
                <details class="od-acc" id="ord-att-acc" open>
                  <summary><span>Daftar Lampiran (${_ojAttachments.length})</span></summary>
                  <div class="od-acc-body">
                    <div id="ord-att-list" style="display:grid;gap:5px">
                      ${_renderOrdAttList()}
                    </div>
                  </div>
                </details>`;
            // ══ Opsi D — peta tahap → seksi menonjol vs terlipat ══
            // Urutan mengikuti apa yang dikerjakan pada tahap itu; yang belum relevan
            // TIDAK dihapus, hanya dilipat jadi baris ringkas dan tetap bisa dibuka.
            // Guard: seksi yang berisi editor/form aktif tidak pernah dilipat, karena
            // Quill & input butuh ukuran nyata saat init.
            const _secHtml = {
              item: itemSectionHtml,
              checklist: checklistMainHtml,
              catatan: catatanHtml,
              berkas: berkasHtml,
              aktivitas: timelineActivityHtml,
            };
            const _secLabel = { item: `Item (${_ojItems.length})`, checklist: 'Checklist', catatan: isTimelineSnapshot ? 'Deskripsi' : 'Catatan', berkas: `Berkas (${_ojAttachments.length})`, aktivitas: 'Aktivitas' };
            const _stage = o.status;
            let _order, _fold;
            if (isTimelineSnapshot) {
              // Brief kerja dibaca dari deskripsi lalu gambar — keduanya paling atas.
              _order = ['catatan', 'berkas', 'checklist', 'item', 'aktivitas'];
              _fold = ['item'];
            } else if (isDraft) {
              _order = ['item', 'catatan', 'berkas', 'checklist'];
              _fold = ['berkas', 'checklist'];
            } else if (['confirmed', 'design_in_progress', 'design_review', 'revision_requested', 'design_approved'].includes(_stage)) {
              _order = ['item', 'berkas', 'checklist', 'catatan'];
              _fold = [];
            } else if (_stage === 'done') {
              _order = ['berkas', 'checklist', 'item', 'catatan'];
              _fold = ['item'];
            } else {
              _order = ['checklist', 'berkas', 'item', 'catatan'];
              _fold = ['item'];
            }
            const _neverFold = new Set();
            if (canEditCatatan) _neverFold.add('catatan');   // Quill butuh ukuran nyata
            if (!lockOrdItems) _neverFold.add('item');       // form tambah item aktif
            const _sectionsHtml = _order.map((k) => {
              const html = _secHtml[k];
              if (!html) return '';
              if (!_fold.includes(k) || _neverFold.has(k)) return html;
              return `<details class="od-fold"><summary><span class="od-fold-t">${esc(_secLabel[k])}</span><span class="od-fold-c">›</span></summary><div class="od-fold-body">${html}</div></details>`;
            }).join('');
            const mainHtml = `
              ${snapBannerHtml}
              ${setupPanelHtml}
              ${infoGroupHtml}
              ${_sectionsHtml}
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
                    <span class="od-section-title" style="margin:0">Label</span>
                    <button class="btn btn-ghost btn-sm" style="height:22px;padding:0 8px;font-size:11px" onclick="openOrdLabelPicker(event)">+ Tambah</button>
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
                    <span class="od-section-title" style="margin:0">Label</span>
                    <button class="btn btn-ghost btn-sm" style="height:22px;padding:0 8px;font-size:11px" onclick="openOrdLabelPicker(event)">+ Tambah</button>
                  </div>
                  <div id="ord-labels-wrap" style="display:flex;flex-wrap:wrap;gap:4px;min-height:18px">${_renderOrdLabelPills()}</div>
                </div>
                ${showFinanceValues ? `<div>
                  <div class="od-paybar-slim"><div class="od-paybar-slim-fill" style="width:${pct}%"></div></div>
                  <div style="display:flex;justify-content:space-between;margin-top:3px;margin-bottom:8px">
                    <span style="font-size:11px;color:var(--text3)">Pembayaran</span>
                    <span style="font-size:11px;font-weight:700;color:var(--success)">${pct}% · ${idr(paid)}</span>
                  </div>
                  <div style="display:flex;flex-direction:column;gap:7px">${summaryRowsHtml}${finInfoHtml}</div>
                </div>` : ''}
                ${showFinanceValues && payRows ? `<div><div class="od-section-title" style="margin-bottom:6px">Riwayat Bayar</div>${payRows}</div>` : ''}
                ${payFormHtml}
                <div>
                  <div class="od-section-title" style="margin-bottom:6px">Aktivitas</div>
                  ${riwayatHtml}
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
            dpInitFromEl('ord-deadline-inp', { ph: 'Pilih tanggal', disabled: lockOrdEdits, onChange: v => saveOrdDeadline(v) });
            // ── Post-render ──
            if (canEditCatatan) { initOrdCatEditor(o.catatan).catch(() => {}); }
            else { _ordCatQuill = null; }
            const discInput = document.getElementById('ord-disc-input');
            if (discInput) { discInput.disabled = !!lockOrdEdits; discInput.onchange = () => saveOrdDiskon(discInput.value); }
            if (hasDPPayment && _payTipe === 'dp') _payTipe = 'pelunasan';
            else if (!hasDPPayment && _payTipe === 'pelunasan') _payTipe = 'dp';
            else if (_payTipe !== 'dp' && _payTipe !== 'lunas' && _payTipe !== 'pelunasan') _payTipe = !hasDPPayment ? 'dp' : 'pelunasan';
            setPayTipe(_payTipe);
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
              document.getElementById('mo-audit-body').innerHTML = `<div style="padding:16px;font-size:12px;color:var(--err)">${e.message || 'Gagal memuat data audit'}</div>`;
            }
          }

          function renderAuditModal() {
            if (!_auditData) return;
            const { audited_at, items } = _auditData;
            const fq = v => { const n = Number(v) || 0; return n % 1 === 0 ? n.toLocaleString('id-ID') : n.toLocaleString('id-ID', { maximumFractionDigits: 3 }); };
            const isReadOnly = !!audited_at;

            const rows = items.map((item, i) => {
              const diff = Number(item.estimated_qty) - Number(item.actual_qty);
              const diffStyle = Math.abs(diff) < 0.001 ? '' : diff > 0
                ? 'color:var(--green)'
                : 'color:var(--err)';
              const diffLabel = Math.abs(diff) < 0.001 ? '—'
                : diff > 0 ? `+${fq(diff)} sisa` : `${fq(Math.abs(diff))} kurang`;
              if (isReadOnly) {
                return `<tr>
                  <td>${esc(item.material_nama)} <span style="color:var(--text3)">${item.satuan || ''}</span></td>
                  <td class="tdr">${fq(item.estimated_qty)}</td>
                  <td class="tdr">${fq(item.actual_qty)}</td>
                  <td class="tdr" style="${diffStyle}">${diffLabel}</td>
                </tr>`;
              }
              return `<tr>
                <td>${esc(item.material_nama)} <span style="color:var(--text3)">${item.satuan || ''}</span></td>
                <td class="tdr">${fq(item.estimated_qty)}</td>
                <td class="tdr"><input type="number" step="any" value="${item.actual_qty}"
                  style="width:72px;text-align:right;padding:4px 6px;border:1px solid var(--border2);border-radius:6px;background:var(--surface);color:var(--text);font-size:12px"
                  oninput="updateAuditItem(${i}, this.value)" min="0"></td>
                <td class="tdr" id="audit-diff-${i}" style="${diffStyle}">${diffLabel}</td>
              </tr>`;
            }).join('');

            const headerExtra = isReadOnly ? '<th class="tdr">Selisih</th>' : '<th class="tdr">Selisih</th>';
            const auditedInfo = isReadOnly
              ? `<div style="font-size:11px;color:var(--green);margin-bottom:10px;font-weight:600">Diaudit pada ${new Date(audited_at).toLocaleDateString('id-ID', { day:'numeric', month:'short', year:'numeric', hour:'2-digit', minute:'2-digit' })}</div>`
              : `<div style="font-size:11px;color:var(--text3);margin-bottom:10px">Isi qty aktual yang dipakai. Biarkan sama jika sesuai estimasi.</div>`;

            document.getElementById('mo-audit-body').innerHTML = `
              ${auditedInfo}
              ${items.length ? `
              <div class="tw">
                <table style="font-size:11px">
                  <thead><tr>
                    <th>Material</th>
                    <th class="tdr">Estimasi</th>
                    <th class="tdr">${isReadOnly ? 'Aktual' : 'Aktual (edit)'}</th>
                    ${headerExtra}
                  </tr></thead>
                  <tbody>${rows}</tbody>
                </table>
              </div>` : '<div style="padding:8px 0;font-size:12px;color:var(--text3)">Tidak ada material teridentifikasi untuk order ini.</div>'}
            `;

            const footer = document.getElementById('mo-audit-footer');
            if (footer) footer.style.display = 'flex';
            if (isReadOnly) {
              footer.innerHTML = '<button class="btn btn-ghost" onclick="cModal(\'mo-material-audit\')">Tutup</button>';
            } else {
              footer.innerHTML = `
                <button class="btn btn-ghost" onclick="cModal('mo-material-audit')">Batal</button>
                <button class="btn btn-acc" style="background:var(--surface);border:1px solid var(--border2);color:var(--text2)" onclick="markAuditOk()">Tandai Sesuai</button>
                <button class="btn btn-acc" onclick="submitAudit()">Simpan Audit</button>
              `;
            }
          }

          function updateAuditItem(idx, val) {
            if (!_auditData?.items) return;
            _auditData.items[idx].actual_qty = parseFloat(val) || 0;
            const item = _auditData.items[idx];
            const diff = Number(item.estimated_qty) - Number(item.actual_qty);
            const fq = v => { const n = Number(v) || 0; return n % 1 === 0 ? n.toLocaleString('id-ID') : n.toLocaleString('id-ID', { maximumFractionDigits: 3 }); };
            const el = document.getElementById(`audit-diff-${idx}`);
            if (!el) return;
            if (Math.abs(diff) < 0.001) { el.textContent = '—'; el.style.color = ''; }
            else if (diff > 0) { el.textContent = `+${fq(diff)} sisa`; el.style.color = 'var(--green)'; }
            else { el.textContent = `${fq(Math.abs(diff))} kurang`; el.style.color = 'var(--err)'; }
          }

          async function submitAudit() {
            if (!_auditData || !_oj) return;
            try {
              const res = await api('POST', `/orders/${_oj.id}/material-audit`, { items: _auditData.items });
              _oj.material_audited_at = new Date().toISOString();
              cModal('mo-material-audit');
              renderOrdModal();
              showToast(`Audit disimpan — ${res.corrections || 0} koreksi dibuat`);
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
