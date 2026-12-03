# Tamannaah Client Book (demo CRM)

Type a TBS product code and the piece's photo, name and price appear instantly, pulled live from tamannaah.com.

**Live demo:** https://shalinijangid30.github.io/Tamannaah/

On GitHub Pages the dashboard, the PDF report and the WhatsApp **app/Web** links work. **Auto-send** (Send now) and opening the WhatsApp desktop app from preview panes need the local server (`python3 scripts/serve.py`), because they use API keys that must never be published.

## Run
```bash
python3 scripts/serve.py
```
Then open http://localhost:5173. The server turns caching off so edits always show. Opening `index.html` directly also works.

## How it works
- On page load, the browser downloads `tamannaah.com/products.json`. The store allows other sites to read it, so no server is needed.
- Each TBS code (the store's SKU) maps to its product. Set codes such as `TBS570 - TBS1012` (pendant + chain) can be found by either part.
- `catalog-snapshot.js` is a saved copy used until the live data arrives, or if the store can't be reached. To refresh it, run `python3 scripts/build-snapshot.py`.
- **Download report** (Insights tab) builds a PDF in the browser with jsPDF, loaded from cdnjs the first time you click it: stats, most-asked-for pieces with photos, breakdowns by type, occasion, budget and staff, and recent entries. Contact details are left out of the PDF.
- **WhatsApp** buttons (each client row, the client details window, and *Save & WhatsApp* on the form) open a send window with an editable message listing the client's pieces, prices and product links. **Open WhatsApp app** asks the local server (`scripts/serve.py`) to open the WhatsApp desktop app on that chat with the message typed in, because preview panes ignore `whatsapp://` links. **WhatsApp Web** works in a regular browser. With **auto-send** set up (Twilio or Meta keys in `.env`, see [SETUP-WHATSAPP.md](SETUP-WHATSAPP.md)), a **Send now** button sends the message and product photos immediately and shows delivery status. Without it, nothing is delivered until someone presses send in WhatsApp. 10-digit numbers are treated as Indian (+91).
- Client entries are saved in this browser only (localStorage). Use **Export CSV** to take them out.

This is a demo project and isn't affiliated with the brand.
