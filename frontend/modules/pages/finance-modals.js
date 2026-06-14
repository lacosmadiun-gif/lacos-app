(function injectFinanceModals() {
  const html = String.raw`
        <!-- Modal: Jurnal Manual -->
        <div class="overlay" id="modal-manual-journal" onclick="if(event.target===this)cModal('modal-manual-journal')">
          <div class="modal" style="width:620px;max-height:90vh;overflow:hidden;display:flex;flex-direction:column">
            <div class="mhd">
              <span class="mtitle">Buat Jurnal Manual</span>
              <button class="btn-icon" onclick="cModal('modal-manual-journal')"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg></button>
            </div>
            <div class="mbd" style="flex:1;overflow-y:auto;display:flex;flex-direction:column;gap:12px">
              <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">
                <div>
                  <label class="lbl">Tanggal</label>
                  <div class="dp-wrap" id="jm-tanggal-wrap" style="display:block"><div class="dp-trigger" id="jm-tanggal-trigger" onclick="dpToggle('jm-tanggal')" style="width:100%"><svg class="dp-ico" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg><span class="dp-val ph" id="jm-tanggal-label">Pilih tanggal</span></div><input type="hidden" id="jm-tanggal"></div>
                </div>
                <div>
                  <label class="lbl">Memo / Keterangan</label>
                  <input type="text" id="jm-memo" class="inp" placeholder="Deskripsi jurnal">
                </div>
              </div>
              <div>
                <label class="lbl" style="margin-bottom:8px">Baris Jurnal</label>
                <div style="overflow-x:auto">
                  <table style="width:100%;border-collapse:collapse;min-width:460px">
                    <thead>
                      <tr style="border-bottom:1px solid var(--border)">
                        <th style="text-align:left;padding:6px 8px;font-size:11px;color:var(--text3);font-weight:600">Akun COA</th>
                        <th style="text-align:right;padding:6px 8px;font-size:11px;color:var(--text3);font-weight:600;width:130px">Debit</th>
                        <th style="text-align:right;padding:6px 8px;font-size:11px;color:var(--text3);font-weight:600;width:130px">Kredit</th>
                        <th style="width:28px"></th>
                      </tr>
                    </thead>
                    <tbody id="jm-lines"></tbody>
                  </table>
                </div>
                <button onclick="addJmLine()" class="btn btn-ghost" style="font-size:11px;padding:5px 12px;margin-top:8px">+ Tambah Baris</button>
              </div>
              <div style="display:flex;align-items:center;gap:16px;padding:10px 12px;background:var(--bg2);border-radius:var(--r-sm);font-size:12px">
                <span><span style="color:var(--text3)">Debit:</span> <span id="jm-total-debit" style="font-weight:700">Rp 0</span></span>
                <span><span style="color:var(--text3)">Kredit:</span> <span id="jm-total-kredit" style="font-weight:700">Rp 0</span></span>
                <span id="jm-balance-status" style="font-size:11px;margin-left:auto"></span>
              </div>
            </div>
            <div class="mft">
              <button class="btn btn-ghost" onclick="cModal('modal-manual-journal')">Batal</button>
              <button class="btn btn-acc" id="jm-save-btn" onclick="saveManualJournal()">Simpan</button>
            </div>
          </div>
        </div>

        <!-- Modal: Tambah COA -->
        <div class="overlay" id="modal-add-coa" onclick="if(event.target===this)cModal('modal-add-coa')">
          <div class="modal" style="width:460px">
            <div class="mhd">
              <span class="mtitle">Tambah Akun Baru</span>
              <button class="btn-icon" onclick="cModal('modal-add-coa')"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg></button>
            </div>
            <div class="mbd" style="display:flex;flex-direction:column;gap:14px">
              <div>
                <label class="lbl">Tipe Akun</label>
                <div id="coa-tipe-pills" style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px">
                  <button class="keu-fchip" data-tipe="asset"     onclick="selectCoaTipe('asset',this)">Asset</button>
                  <button class="keu-fchip" data-tipe="liability" onclick="selectCoaTipe('liability',this)">Liabilitas</button>
                  <button class="keu-fchip" data-tipe="equity"    onclick="selectCoaTipe('equity',this)">Ekuitas</button>
                  <button class="keu-fchip" data-tipe="revenue"   onclick="selectCoaTipe('revenue',this)">Pendapatan</button>
                  <button class="keu-fchip on" data-tipe="expense" onclick="selectCoaTipe('expense',this)">Beban</button>
                </div>
              </div>
              <div>
                <label class="lbl">Grup / Parent</label>
                <select id="coa-parent" class="inp">
                  <option value="">(Tanpa parent — akun level atas)</option>
                </select>
              </div>
              <div>
                <label class="lbl">Nama Akun</label>
                <input type="text" id="coa-nama" class="inp" placeholder="mis. Biaya Dekorasi Kantor" autocomplete="off">
              </div>
              <div>
                <label class="lbl">Kode Akun</label>
                <input type="text" id="coa-kode" class="inp" placeholder="5-xxxx" autocomplete="off">
                <div id="coa-kode-hint" style="font-size:11px;color:var(--text3);margin-top:5px"></div>
              </div>
              <div style="display:flex;align-items:center;gap:8px;padding:8px 12px;background:var(--bg2);border-radius:var(--r-sm)">
                <span style="font-size:12px;color:var(--text3)">Normal Balance</span>
                <span id="coa-nb-badge" style="font-size:12px;font-weight:700;padding:2px 10px;border-radius:10px;margin-left:auto"></span>
                <input type="hidden" id="coa-normal-balance" value="debit">
              </div>
            </div>
            <div class="mft">
              <button class="btn btn-ghost" onclick="cModal('modal-add-coa')">Batal</button>
              <button class="btn btn-acc" onclick="saveAddCoa()">Simpan Akun</button>
            </div>
          </div>
        </div>
`;

  const anchor = document.currentScript;
  if (anchor) anchor.insertAdjacentHTML('afterend', html);
  else document.body.insertAdjacentHTML('beforeend', html);
})();
