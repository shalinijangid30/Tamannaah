# Setting up WhatsApp auto-send

Once this is set up, the WhatsApp window shows a **Send now** button. It sends the message, plus a photo of each product, straight to the client. There's no need to press send in WhatsApp.

Choose **one** provider. You create the account and keys yourself; the dashboard only reads them from a `.env` file on your Mac.

| | **A. Twilio sandbox** | **B. Meta WhatsApp Cloud API** |
|---|---|---|
| Time to set up | ~5 minutes | ~20–30 minutes |
| Sent from | Twilio's shared test number (+1 415 523 8886) | A business number of your own |
| Who can receive | Phones that have sent a "join" code to the sandbox | Up to 5 numbers you verify (test mode); anyone after business verification |
| Cost | Free trial credit | Free test number; per-conversation pricing in production |
| Best for | Showing the demo working today | The real setup |

**Rule for both:** WhatsApp only allows free-form messages within **24 hours of the client last messaging you**. Outside that window, businesses must use a template Meta has approved. For a demo, send a quick "hi" from the receiving phone first.

---

## Option A: Twilio sandbox (quickest)

1. Sign up at https://www.twilio.com/try-twilio. It's free and comes with trial credit.
2. In the Twilio Console, open **Messaging → Try it out → Send a WhatsApp message**.
3. On the phone that should receive the messages (for example yours, +91 99116 11995), send the message shown there (it looks like `join <two-words>`) to **+1 415 523 8886** on WhatsApp. Twilio replies to confirm.
4. Copy your **Account SID** and **Auth Token** from the Console dashboard.
5. In the project folder, make a copy of `.env.example` named `.env` and fill it in:
   ```
   WHATSAPP_PROVIDER=twilio
   TWILIO_ACCOUNT_SID=AC...
   TWILIO_AUTH_TOKEN=...
   TWILIO_WHATSAPP_FROM=whatsapp:+14155238886
   ```
6. Open a client with that phone number, click the WhatsApp icon, then **Send now**.

If the receiving phone hasn't joined the sandbox, the window says so. The sandbox connection expires after 3 days without messages; send the join message again to renew it.

## Option B: Meta WhatsApp Cloud API (your own number)

1. Go to https://developers.facebook.com/apps and choose **Create app → Business**, then add the **WhatsApp** product.
2. Under **WhatsApp → API Setup** you get a free **test number**, a **Phone number ID** and a **temporary access token** (valid 24 hours).
3. In **To**, add the phones that will receive messages (up to 5) and verify each one with the code Meta sends.
4. From each receiving phone, message the test number once ("hi"). This opens the 24-hour window.
5. Fill in `.env`:
   ```
   WHATSAPP_PROVIDER=meta
   META_ACCESS_TOKEN=EAAG...
   META_PHONE_NUMBER_ID=1234567890
   ```
6. **Send now** will work from the dashboard.

To send from your own number (for example +91 99116 11995), add it under **WhatsApp → Phone numbers**. The number must either not be active on the regular WhatsApp app, or be set up with Meta's WhatsApp Business app coexistence option. For an access token that doesn't expire, create a **System User** token in Meta Business Settings.

---

## Checking it works
- When you start the server, its first lines show `WhatsApp auto-send: twilio` (or `meta`), or `not set up`.
- After you click **Send now**, the window shows **Delivered ✓✓** or **Read ✓✓** (Twilio), or **Accepted by WhatsApp** (Meta), or explains why it failed.
- On the Clients tab, a client who has been sent a message gets a small ✓ on their WhatsApp icon.

Keep `.env` private. Never paste its contents into the page, a chat or a shared document.
