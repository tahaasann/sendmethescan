# Send Me The Scan

Scan any paper with a phone, then send it as PDF, JPG, PNG, Word, Excel, CSV, text or JSON. Or send a link and let someone else scan their papers for you, with nothing to install.

A static web app: no server, no build step. Scans stay in the phone's own database (IndexedDB). A request link carries its content after the `#`, which browsers do not send to servers.

- `js/vision.js` finds the page, straightens and cleans it (runs in a worker)
- On phones whose browser offers no real photos (iPhones), the phone's own camera takes the picture; elsewhere `js/camera.js` shows a live camera
- `js/ocr.js` + `vendor/tesseract` read text on the phone (Turkish and English)
- `js/fields.js` picks out invoice facts, `js/pdf.js` and `js/office.js` write the files
- `js/report.js` packs what the reader saw, when a page could not be read and the person wants to pass it on
- `js/request.js` makes and reads request links, `js/send.js` shares files and posts to a webhook

Run: any static server, e.g. `python -m http.server 8766`. The camera needs `localhost` or HTTPS.

Test: `node --test test/*.test.mjs`, then `node test/e2e.mjs` (needs Chrome and ffmpeg; `scan`, `hold`, `phone`, `request`, `rest` or `read` runs one part).

On a real phone: `node test/phone.mjs` opens the app over HTTPS to phones on the same Wi-Fi and prints the address. The phone warns about the certificate once. Errors and timings from the phone show up in that window. A button on the page can also send the photo to `.phone/photos` on the computer; nothing is sent without pressing it.

Published copy: `node test/live.mjs https://address/`.

Release: raise `VERSION` in `sw.js`, or installed phones keep the old files.

Third-party parts: Tesseract.js (Apache-2.0), Archivo (OFL-1.1).
