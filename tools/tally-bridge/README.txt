IT Paradise <-> Tally bridge (optional auto-sync)
=================================================
1. Install Node.js 18+ on the computer where Tally runs (https://nodejs.org).
2. Tally Prime: Help (F1) > Settings > Connectivity > "TallyPrime acts as" = Both, Port = 9000.
   Tally ERP 9: F12 > Advanced Configuration > Client/Server = Both, Port 9000.
3. Open config.json (created on first run) and paste:
     server = your CRM web address,  key = CRM > Settings > Tally > Tally key
4. In CRM > Settings > Tally: set the company name, ledger names and turn ON "Auto-sync".
5. Double-click start-bridge.bat and keep the window open (or add it to Windows Startup).

Every 5 minutes new invoices and receipts are created in Tally; every hour Tally's
customer ledgers (Sundry Debtors) and stock items are copied into the CRM.
Without the bridge you can still use CRM > Settings > Tally > "Download Tally XML"
and import it in Tally via Import > Vouchers / Masters.
