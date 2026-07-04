          async function saveOrdCatatan(val) {
            const inp = document.getElementById('ord-cat-inp');
            const sts = document.getElementById('ord-cat-sts');
            try {
              await api('PUT', `/orders/${_oj.id}`, { catatan: val || null });
              _oj.catatan = val;
              const i = ORDERS.findIndex((o) => o.id === _oj.id);
              if (i >= 0) ORDERS[i].catatan = val;
              syncTimelineOrderSideData();
              if (inp) { inp.style.borderColor = 'var(--success)'; setTimeout(() => { const el = document.getElementById('ord-cat-inp'); if (el) el.style.borderColor = ''; }, 1500); }
              if (sts) { sts.textContent = 'Tersimpan'; sts.style.color = 'var(--success)'; setTimeout(() => { const el = document.getElementById('ord-cat-sts'); if (el) el.textContent = ''; }, 2500); }
            } catch {
              if (sts) { sts.textContent = 'Gagal menyimpan'; sts.style.color = 'var(--danger)'; }
            }
          }
          // Render ulang preview markdown ringan di bawah textarea Catatan/Deskripsi.
          function ordCatPreview(val) {
            const el = document.getElementById('ord-cat-preview');
            if (el) el.innerHTML = mdLite(val);
          }
          // Wrap selected text (atau sisip di posisi kursor) dengan penanda markdown, mis. ** buat bold.
          function ordCatWrap(marker) {
            const ta = document.getElementById('ord-cat-inp');
            if (!ta) return;
            const start = ta.selectionStart, end = ta.selectionEnd;
            const val = ta.value;
            const selected = val.slice(start, end);
            ta.value = val.slice(0, start) + marker + selected + marker + val.slice(end);
            ta.focus();
            ta.selectionStart = start + marker.length;
            ta.selectionEnd = start + marker.length + selected.length;
            ordCatPreview(ta.value);
          }
          // Tambah prefix "- " ke tiap baris yang lagi di-select (atau baris kursor kalau nggak ada seleksi).
          function ordCatBullet() {
            const ta = document.getElementById('ord-cat-inp');
            if (!ta) return;
            const start = ta.selectionStart, end = ta.selectionEnd;
            const val = ta.value;
            const lineStart = val.lastIndexOf('\n', start - 1) + 1;
            const lineEnd = val.indexOf('\n', end) === -1 ? val.length : val.indexOf('\n', end);
            const block = val.slice(lineStart, lineEnd);
            const newBlock = block.split('\n').map(l => /^[-*]\s+/.test(l) ? l : `- ${l}`).join('\n');
            ta.value = val.slice(0, lineStart) + newBlock + val.slice(lineEnd);
            ta.focus();
            ta.selectionStart = lineStart;
            ta.selectionEnd = lineEnd + (newBlock.length - block.length);
            ordCatPreview(ta.value);
          }
          function ordCatKeydown(ev) {
            if (!(ev.ctrlKey || ev.metaKey)) return;
            const k = ev.key.toLowerCase();
            if (k === 'b') { ev.preventDefault(); ordCatWrap('**'); }
            else if (k === 'i') { ev.preventDefault(); ordCatWrap('*'); }
          }
          async function saveOrdType(val) {
            if (!_oj) return;
            try {
              const updated = await api('PUT', `/orders/${_oj.id}`, { order_type: val });
              _oj = setState('_oj', { ..._oj, ...updated });
              const i = ORDERS.findIndex(o => o.id === _oj.id);
              if (i >= 0) ORDERS[i].order_type = val;
              syncOrdRowPatch(_oj.id, { order_type: val });
              renderOrdModal();
              rOrd();
            } catch { }
          }
