#!/usr/bin/env python3
"""
Import cashflow Excel (format LACOS) ke DB lokal Supabase.
Usage: python scripts/import-cashflow.py <path-ke-file.xlsx> [--dry-run]

- Auto-detect bulan/tahun dari header Excel
- Import CASHFLOW BCA dan CASHFLOW BRI
- Generate inflow/outflow records
- Generate double-entry journal entries per transaksi
- Idempotent: skip duplikat berdasarkan (tanggal, nominal, keterangan, account_id)
"""

import sys
import os
import uuid
from datetime import date
import openpyxl
import psycopg2
import psycopg2.extras

DB_URL = "postgresql://postgres:postgres@127.0.0.1:54322/postgres"

BULAN_MAP = {
    "JANUARI": 1, "FEBRUARI": 2, "MARET": 3, "APRIL": 4,
    "MEI": 5, "JUNI": 6, "JULI": 7, "AGUSTUS": 8,
    "SEPTEMBER": 9, "OKTOBER": 10, "NOVEMBER": 11, "DESEMBER": 12,
}

SHEET_ACCOUNT_KODE = {
    "CASHFLOW BCA": "1-1102",
    "CASHFLOW BRI": "1-1103",
}

# ── Keyword rules untuk kategorisasi KELUAR ─────────────────────────────────
# Dicek berurutan — first match wins. Semua uppercase.

SKIP_KEYWORDS = [
    "PENARIKAN TUNAI", "PENERIMAAN DARI BANK", "PENGAMBILAN KAS KECIL",
    "PINJAM KAS KECIL", "UANG BELANJA DARI BU AYU",
]

PRIVE_KEYWORDS = ["PRIVE"]

GAJI_KEYWORDS = ["GAJI", "KASBON", "FEE MAS", "FEE PAK"]

MATERIAL_KEYWORDS = [
    "AKRILIK", "MAG BENING", "MAG HITAM", "MAG 3MM", "MAG 2MM",
    "PEMBELIAN MAG", "PEMBELIAN AKRILIK", "PEMBELIAN MC",
    "ACP", "PVC", "TRIPLEK", "HOLLOW", "PIPA GALV", "PIPA KOTAK", "PIPA DUCK",
    "PLAT STAINLESS", "PLAT ALUMUNIUM", "KAWAT LAS", "KABEL",
    "LAMPU", "LEM FOX", "THINNER", "TINNER", "PEMBAYARAN THINNER", "BAYAR CAT DAN TINER",
    "ENDMILL", "FLUSH ROUTER", "SILICONE SEALANT", "SEALANT",
    "STOP KONTAK", "SOKET DC", "STEKER", "AMPLAS", "MC KUNING",
    "MELAMIN", "RANTAI", "CAT COLOR", "CAT MERAH", "CAT KUNING", "CAT 1KG",
    "BAYAR CAT", "SETICKER ONEWAY", "STICKER POSPOR",
    "DRILING", "ISI CUTTER", "SEKRUP", "PEMBY SHOPE",
    "PEMBELIAN SILICONE", "PEMBELIAN LAMPU", "PEMBELIAN MAG",
]

# Semua lainnya → OPERASIONAL (5-3004)


def categorize_keluar(item: str, ket: str) -> str:
    """
    Return: 'skip' | 'prive' | 'gaji' | 'material' | 'operasional'
    """
    text = (item + " " + ket).upper()

    for kw in SKIP_KEYWORDS:
        if kw in text:
            return "skip"

    for kw in PRIVE_KEYWORDS:
        if kw in text:
            return "prive"

    for kw in GAJI_KEYWORDS:
        if kw in text:
            return "gaji"

    for kw in MATERIAL_KEYWORDS:
        if kw in text:
            return "material"

    return "operasional"


def categorize_masuk(customer: str, ket: str) -> str:
    """
    Return: 'dp' | 'pendapatan'
    """
    if not customer:
        return "pendapatan"
    text = (ket or "").upper()
    if "DP" in text.split() or text.startswith("DP"):
        return "dp"
    return "pendapatan"


def parse_month_year(ws):
    bulan_str, tahun = None, None
    for row in ws.iter_rows(min_row=1, max_row=5, values_only=True):
        for v in row:
            if v and str(v).strip().upper() in BULAN_MAP:
                bulan_str = str(v).strip().upper()
            if isinstance(v, (int, float)) and not isinstance(v, bool) and 2020 <= v <= 2099:
                tahun = int(v)
    if not bulan_str or not tahun:
        raise ValueError(f"Tidak bisa detect bulan/tahun. bulan={bulan_str}, tahun={tahun}")
    return BULAN_MAP[bulan_str], tahun


def normalize_posting(val):
    if not val:
        return None
    v = str(val).strip().upper()
    for p in ("KAS MASUK", "BANK MASUK", "KAS KELUAR", "BANK KELUAR"):
        if p in v:
            return p
    return None


def load_coa(cur) -> dict:
    cur.execute("SELECT kode, id FROM chart_of_accounts")
    return {row[0]: row[1] for row in cur.fetchall()}


def get_or_create_account(cur, nama, tipe="bank"):
    cur.execute("SELECT id FROM accounts WHERE UPPER(nama) = UPPER(%s) LIMIT 1", (nama,))
    row = cur.fetchone()
    if row:
        return row[0]
    new_id = str(uuid.uuid4())
    cur.execute(
        "INSERT INTO accounts (id, nama, tipe, saldo_awal) VALUES (%s, %s, %s, 0) RETURNING id",
        (new_id, nama, tipe)
    )
    return cur.fetchone()[0]


def insert_journal(cur, tanggal, memo, debit_coa_id, kredit_coa_id, nominal, nomor, bulan, tahun):
    je_id = str(uuid.uuid4())
    cur.execute("""
        INSERT INTO journal_entries (id, nomor, tanggal, memo, source_type)
        VALUES (%s, %s, %s, %s, 'manual')
        RETURNING id
    """, (je_id, nomor, tanggal, memo))

    for coa_id, debit, kredit in [
        (debit_coa_id,  nominal, 0),
        (kredit_coa_id, 0, nominal),
    ]:
        cur.execute("""
            INSERT INTO journal_lines (id, journal_entry_id, coa_id, debit, kredit, keterangan)
            VALUES (%s, %s, %s, %s, %s, %s)
        """, (str(uuid.uuid4()), je_id, coa_id, debit, kredit, memo))


def parse_sheet(ws, bulan, tahun, account_id, kas_coa_id, bank_coa_id,
                coa, dry_run, cur, sheet_name):
    n_in = n_out = n_skip = n_je = 0
    je_counter = 0

    bulan_str = [k for k, v in BULAN_MAP.items() if v == bulan][0]
    prefix = f"HIST-{sheet_name.split()[-1]}-{bulan_str[:3]}{tahun}"

    for row in ws.iter_rows(min_row=6, max_row=ws.max_row, values_only=True):
        tgl_raw  = row[1]
        customer = str(row[2] or "").strip()
        item     = str(row[4] or "").strip()
        ket      = str(row[5] or "").strip()
        total    = row[9]
        pos_akun = str(row[10] or "").strip().upper()
        posting  = normalize_posting(row[11])

        if not posting or pos_akun == "SALDO AWAL" or not total or total == 0:
            continue
        try:
            tanggal = date(tahun, bulan, int(tgl_raw))
        except (TypeError, ValueError):
            n_skip += 1
            continue

        nominal = abs(float(total))
        parts = [p for p in [item, ket, customer] if p]
        memo = " | ".join(parts) or "-"

        is_kas   = "KAS" in posting
        kas_bank_coa = kas_coa_id if is_kas else bank_coa_id

        is_masuk = posting in ("KAS MASUK", "BANK MASUK")
        je_counter += 1
        nomor = f"{prefix}-{je_counter:04d}"

        if is_masuk:
            # ── INFLOW ─────────────────────────────────────
            if not dry_run:
                cur.execute("""
                    SELECT id FROM inflow
                    WHERE tanggal=%s AND nominal=%s AND keterangan=%s AND account_id=%s LIMIT 1
                """, (tanggal, nominal, memo, account_id))
                if cur.fetchone():
                    n_skip += 1
                    continue
                cur.execute("""
                    INSERT INTO inflow (tanggal, nominal, keterangan, account_id)
                    VALUES (%s, %s, %s, %s)
                """, (tanggal, nominal, memo, account_id))

            # Journal: Debit Kas/Bank, Credit Pendapatan atau Uang Muka
            cat = categorize_masuk(customer, ket)
            if cat == "dp":
                kredit_coa = coa.get("2-1001")   # Uang Muka Customer
            else:
                kredit_coa = coa.get("4-1001")   # Pendapatan Retail

            if not dry_run and kas_bank_coa and kredit_coa:
                insert_journal(cur, tanggal, memo, kas_bank_coa, kredit_coa, nominal, nomor, bulan, tahun)
                n_je += 1
            elif dry_run:
                n_je += 1
            n_in += 1

        else:
            # ── OUTFLOW ────────────────────────────────────
            cat = categorize_keluar(item, ket)

            if cat == "skip":
                n_skip += 1
                continue

            if not dry_run:
                cur.execute("""
                    SELECT id FROM outflow
                    WHERE tanggal=%s AND nominal=%s AND keterangan=%s AND account_id=%s LIMIT 1
                """, (tanggal, nominal, memo, account_id))
                if cur.fetchone():
                    n_skip += 1
                    continue
                cur.execute("""
                    INSERT INTO outflow (tanggal, nominal, keterangan, account_id)
                    VALUES (%s, %s, %s, %s)
                """, (tanggal, nominal, memo, account_id))

            # Journal: Debit COA expense, Credit Kas/Bank
            if cat == "prive":
                debit_coa = coa.get("3-3001")    # Laba Ditahan
            elif cat == "gaji":
                debit_coa = coa.get("5-4001")    # Biaya Gaji & Kasbon
            elif cat == "material":
                debit_coa = coa.get("1-1300")    # Persediaan
            else:
                debit_coa = coa.get("5-3004")    # Beban Operasional (default)

            if not dry_run and debit_coa and kas_bank_coa:
                insert_journal(cur, tanggal, memo, debit_coa, kas_bank_coa, nominal, nomor, bulan, tahun)
                n_je += 1
            elif dry_run:
                n_je += 1
            n_out += 1

    return n_in, n_out, n_skip, n_je


def main():
    args = sys.argv[1:]
    if not args:
        print("Usage: python import-cashflow.py <file.xlsx> [--dry-run]")
        sys.exit(1)

    xlsx_path = args[0]
    dry_run = "--dry-run" in args

    if not os.path.exists(xlsx_path):
        print(f"File tidak ditemukan: {xlsx_path}")
        sys.exit(1)

    print(f"{'[DRY RUN] ' if dry_run else ''}Membaca: {xlsx_path}")
    wb = openpyxl.load_workbook(xlsx_path, data_only=True)

    conn = psycopg2.connect(DB_URL)
    cur = conn.cursor()

    coa = load_coa(cur)
    kas_coa_id  = coa.get("1-1101")
    missing = [k for k in ["1-1101","1-1300","2-1001","3-3001","4-1001","5-3004"] if k not in coa]
    if missing:
        print(f"WARNING: COA tidak ditemukan: {missing}")

    total_in = total_out = total_skip = total_je = 0

    for sheet_name, bank_kode in SHEET_ACCOUNT_KODE.items():
        if sheet_name not in wb.sheetnames:
            print(f"\nSheet '{sheet_name}' tidak ada, skip.")
            continue

        ws = wb[sheet_name]
        bulan, tahun = parse_month_year(ws)
        akun_nama = sheet_name.replace("CASHFLOW ", "").title()
        print(f"\n[{sheet_name}] Bulan: {bulan:02d}/{tahun}, Akun: {akun_nama}")

        account_id  = None
        bank_coa_id = coa.get(bank_kode)
        if not dry_run:
            account_id = get_or_create_account(cur, akun_nama, tipe="bank")
            print(f"  Account ID : {account_id}")
        if not bank_coa_id:
            print(f"  WARNING: COA {bank_kode} tidak ada di chart_of_accounts, bank journal skip.")

        n_in, n_out, n_skip, n_je = parse_sheet(
            ws, bulan, tahun, account_id, kas_coa_id, bank_coa_id,
            coa, dry_run, cur, sheet_name
        )
        print(f"  Inflow     : {n_in}")
        print(f"  Outflow    : {n_out}")
        print(f"  Skip       : {n_skip}")
        print(f"  Journal JE : {n_je}")
        total_in += n_in; total_out += n_out; total_skip += n_skip; total_je += n_je

    if not dry_run:
        conn.commit()
        print(f"\nCommit selesai.")
    else:
        print(f"\n[DRY RUN] Tidak ada yang ditulis ke DB.")

    print(f"\nTotal inflow   : {total_in}")
    print(f"Total outflow  : {total_out}")
    print(f"Total skip     : {total_skip}")
    print(f"Total journal  : {total_je} JE ({total_je*2} lines)")

    cur.close()
    conn.close()


if __name__ == "__main__":
    main()
