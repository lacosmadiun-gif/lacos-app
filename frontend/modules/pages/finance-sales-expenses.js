let _salesExpenseCode = '';

function rFinSalesExpenses(d) {
  _salesExpenseCode = '';
  const row = (label, value, total = false) => `<tr><td class="${total ? 'u-fw700' : ''}">${esc(label)}</td><td class="u-tr ${total ? 'u-fw700' : ''}">${finRp(value)}</td></tr>`;
  const section = (label, group) => `<tr><th colspan="2" class="u-tl">${label}</th></tr>`
    + (d.akun || []).filter(a => a.kelompok === group).map(a => row(a.nama, a.nilai)).join('');
  const basis = d.periodikSejak
    ? `Basis jurnal penjualan; biaya bahan dari pembelian tunai sampai ${esc(d.periodikSejak)}, sesudahnya dari opname bulanan; HPP resep per order dikecualikan.`
    : 'Basis jurnal penjualan; pembelian bahan baku tunai; HPP resep per order dikecualikan.';
  // Metode periodik: biaya bahan baru masuk saat opname diposting.
  const tunggu = (d.bulanTanpaOpname || []).length
    ? `<p class="u-t11 u-danger u-mb12">Biaya bahan ${esc(d.bulanTanpaOpname.join(', '))} belum dihitung — menunggu opname. Hasil neto bulan itu masih terlalu tinggi.</p>`
    : '';
  return `<section aria-label="Penjualan dan Expenses">
    <h3 class="u-t13 u-mb8">Penjualan &amp; Expenses</h3>
    <p class="u-t11 u-text3 u-mb12">${basis}</p>${tunggu}
    <div class="tw"><table><tbody>
      ${section('PENJUALAN', 'Penjualan')}
      ${row('Omzet Penjualan Neto', d.pendapatan, true)}
      ${section('EXPENSES', 'Expenses')}
      ${row('Total Expenses', d.totalBeban, true)}
      ${row('Hasil Neto Penjualan - Expenses', d.labaBersih, true)}
      ${section('PENYESUAIAN DI LUAR PENJUALAN', 'Nonpenjualan')}
      ${row('Hasil Neto Setelah Penyesuaian', d.hasilSetelahPenyesuaian, true)}
    </tbody></table></div>
    <h3 class="u-t13 u-mb8">Rincian Transaksi</h3>
    <div class="u-flex u-wrap u-ac u-g8 u-mb12">
      <input class="inp u-f1 u-min0" id="sales-expense-search" type="search" aria-label="Cari rincian transaksi" placeholder="Cari kategori, jurnal, atau keterangan" oninput="rSalesExpenseTransactions()">
      <div class="csel">
        <input type="hidden" id="sales-expense-category" value="" onchange="rSalesExpenseTransactions()">
        <div class="csel-trigger" role="button" tabindex="0" aria-label="Kategori laporan" onclick="csToggle(this)" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();csToggle(this)}">
          <span class="csel-val">Semua kategori</span>
          <svg class="csel-chev" width="10" height="6" viewBox="0 0 10 6" fill="none"><path d="M1 1l4 4 4-4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>
        </div>
        <div class="csel-dd">
          <div class="csel-item active" data-val="" onclick="csPick(this)">Semua kategori</div>
          ${(d.akun || []).map(a => `<div class="csel-item" data-val="${esc(a.kode)}" onclick="csPick(this)">${esc(a.nama)}</div>`).join('')}
        </div>
      </div>
    </div>
    <div id="sales-expense-transactions" class="tw">${_rSalesExpenseTransactions(d, '')}</div>
  </section>`;
}

function rSalesExpenseTransactions() {
  const target = document.getElementById('sales-expense-transactions');
  _salesExpenseCode = document.getElementById('sales-expense-category')?.value || '';
  if (target && _finData?.basis === 'sales-expenses') target.innerHTML = _rSalesExpenseTransactions(_finData);
}

function _rSalesExpenseTransactions(d, search) {
  const query = (search ?? document.getElementById('sales-expense-search')?.value ?? '').trim().toLowerCase();
  const rows = (d.transaksi || []).filter(t => (!_salesExpenseCode || t.kode === _salesExpenseCode)
    && (!query || [t.nama, t.kode, t.kodeSumber, t.namaSumber, t.nomor, t.memo, t.keterangan]
      .some(value => String(value || '').toLowerCase().includes(query))));
  const body = rows.map(t => `<tr>
    <td>${esc(String(t.tanggal).slice(0, 10))}</td><td>${esc(t.nomor)}</td>
    <td>${esc(t.nama)}</td><td>${esc(t.kodeSumber)}</td><td>${esc(t.keterangan)}</td>
    <td class="u-tr">${finRp(t.debit)}</td><td class="u-tr">${finRp(t.kredit)}</td>
    <td>${esc(t.kelompok)}</td><td class="u-tr">${finRp(t.nilai)}</td>
  </tr>`).join('');
  return `<p class="u-t11 u-text3">${rows.length} baris transaksi</p>
    <table><thead><tr><th>Tanggal</th><th>No. Jurnal</th><th>Kategori Laporan</th><th>Kode Sumber</th><th>Keterangan</th><th class="u-tr">Debit</th><th class="u-tr">Kredit</th><th>Kelompok</th><th class="u-tr">Nilai Neto</th></tr></thead>
    <tbody>${body || '<tr><td colspan="9" class="u-tc">Tidak ada transaksi</td></tr>'}</tbody></table>`;
}
