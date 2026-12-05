const ReceiptCapture = (() => {
  const allowedFormats = new Set(['image/png', 'image/jpeg', 'image/webp']);
  const number = '([\\d]+(?:[,.\\s]\\d{2,3})*(?:\\.\\d{1,2})?)';
  const currency = '(?:₹|INR|Rs\\.?|Re\\.?)';
  const total = new RegExp('\\b(?:grand\\s+total|net\\s+(?:amount|payable)|total\\s+(?:amount|paid|payable|due)|amount\\s+(?:paid|payable|due)|paid\\s+amount|total)\\b\\s*[:=]?\\s*(?:' + currency + '\\s*)?' + number, 'i');
  const money = new RegExp(currency + '\\s*' + number, 'gi');
  let loadingLibrary;

  function isoDate(value) {
    const formatted = String(value ?? '').trim();
    let year;
    let month;
    let day;
    const iso = formatted.match(/\b(20\d{2})[./-](\d{1,2})[./-](\d{1,2})\b/);
    const dmy = formatted.match(/\b(\d{1,2})[./-](\d{1,2})[./-](20\d{2})\b/);
    const named = formatted.match(/\b(\d{1,2})\s+([a-z]{3,9})[\s,-]+(20\d{2})\b/i);
    if (iso) [, year, month, day] = iso;
    else if (dmy) [, day, month, year] = dmy;
    else if (named) {
      [, day, month, year] = named;
      month = String('jan feb mar apr may jun jul aug sep oct nov dec'.split(' ').indexOf(month.slice(0, 3).toLowerCase()) + 1);
    } else return '';

    const result = [year, month.padStart(2, '0'), day.padStart(2, '0')].join('-');
    const date = new Date(result + 'T00:00:00Z');
    return Number.isNaN(+date) || date.toISOString().slice(0, 10) !== result ? '' : result;
  }

  function amountText(value) {
    const clean = String(value ?? '').trim().replace(/^(?:₹|INR|Rs\.?)\s*/i, '').replace(/[,\s]/g, '');
    if (!/^\d{1,10}(?:\.\d{1,2})?$/.test(clean) || Number(clean) <= 0 || Number(clean) > 1000000000) return '';
    const [rupees, paise = ''] = clean.split('.');
    return rupees.replace(/^0+(?=\d)/, '') + '.' + paise.padEnd(2, '0');
  }

  function parseText(text, confidence = null) {
    const lines = text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    let amount = '';
    for (const [index, line] of lines.entries()) {
      if (/sub[\s-]?total|^tax\b|discount|saving/i.test(line)) continue;
      const match = line.match(total) || (/\b(?:grand total|amount paid|total|net payable)\b\s*[:=]?\s*$/i.test(line)
        ? (line + ' ' + (lines[index + 1] || '')).match(total) : null);
      if (match) amount = amountText(match[1]) || amount;
    }
    if (!amount) {
      const fallback = [...new Set([...text.matchAll(money)].map((match) => amountText(match[1])).filter(Boolean))];
      amount = fallback.length === 1 ? fallback[0] : '';
    }

    const labelledDate = lines.find((line) => /\b(?:receipt date|transaction date|invoice date|paid on|^date)\b/i.test(line) && isoDate(line));
    const date = isoDate(labelledDate || lines.find((line) => !/\b(?:due|expiry)\b/i.test(line) && isoDate(line)));
    const reference = text.match(/(?:UPI\s*(?:transaction\s*)?(?:ref(?:erence)?|id)|UTR|payment\s*(?:ref(?:erence)?|id)|transaction\s*(?:ref(?:erence)?|id)|\bref(?:erence)?)\s*[:#=-]?\s*([a-z0-9][a-z0-9-]{3,63})\b/i)?.[1] || '';
    const labelledMerchant = lines.find((line) => /^(?:merchant|paid to|vendor)\s*:/i.test(line));
    const merchant = labelledMerchant?.replace(/^[^:]+:\s*/, '') || lines.find((line) =>
      /\p{L}{2}/u.test(line) && !/\b(?:date|amount|upi|ref|inr|receipt|invoice|bill|total|gstin|tax|utr|paid|payment)\b|₹/i.test(line) && !isoDate(line)
    ) || '';
    return { merchant: merchant.slice(0, 120), amount, date, reference, category: '', confidence };
  }

  function mergeFields(local, suggestions) {
    return {
      merchant: local.merchant || suggestions?.merchant || '',
      amount: local.amount || amountText(suggestions?.amount),
      date: local.date || isoDate(suggestions?.date),
      reference: local.reference || suggestions?.reference || '',
      category: suggestions?.category || '',
      confidence: local.confidence ?? suggestions?.confidence ?? null,
    };
  }

  function loadLibrary() {
    if (loadingLibrary) return loadingLibrary;
    loadingLibrary = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = '/ocr-assets/tesseract.min.js';
      script.onload = () => resolve(window.Tesseract);
      script.onerror = () => {
        loadingLibrary = null;
        script.remove();
        reject(new Error('The image scanner could not load. Try again or enter the receipt fields manually.'));
      };
      document.head.appendChild(script);
    });
    return loadingLibrary;
  }

  async function scan(image, onProgress) {
    let canvas = image;
    if (image instanceof Blob) {
      if (!allowedFormats.has(image.type) || image.size > 10000000 || !image.size) {
        throw new Error('Choose a PNG, JPEG, or WebP image under 10 MB.');
      }
      const bitmap = await createImageBitmap(image);
      try {
        const scale = Math.min(1, 2500 / Math.max(bitmap.width, bitmap.height));
        canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(bitmap.width * scale));
        canvas.height = Math.max(1, Math.round(bitmap.height * scale));
        const context = canvas.getContext('2d');
        context.fillStyle = '#fff';
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      } finally {
        bitmap.close();
      }
    }

    const { createWorker, PSM } = await loadLibrary();
    const root = new URL('/ocr-assets/', window.location.origin);
    const worker = await createWorker('eng', 1, {
      workerPath: new URL('worker.min.js', root).href, corePath: root.href, langPath: root.href.slice(0, -1),
      workerBlobURL: false, logger: onProgress, errorHandler: () => {},
    });
    try {
      await worker.setParameters({ tessedit_pageseg_mode: PSM.AUTO });
      const { data } = await worker.recognize(canvas);
      const text = data.text.trim();
      if (!text) throw new Error('No text was found. Try a sharper image or fill in the fields manually.');
      return { text, fields: parseText(text, Number.isFinite(data.confidence) ? data.confidence / 100 : null) };
    } finally {
      await worker.terminate();
    }
  }

  function sampleImage() {
    const canvas = document.createElement('canvas');
    canvas.width = 960;
    canvas.height = 560;
    const context = canvas.getContext('2d');
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = '#141a26';
    context.font = 'bold 52px Arial';
    context.fillText('METRO RAIL', 64, 94);
    context.font = '36px Arial';
    context.fillText('Receipt date: 05/12/2026', 64, 186);
    context.fillText('UPI Ref: 6205103312', 64, 252);
    context.fillText('Fare: INR 400.00', 64, 333);
    context.fillText('Tax: INR 20.00', 64, 391);
    context.font = 'bold 45px Arial';
    context.fillText('Grand total: INR 420.00', 64, 491);
    return canvas;
  }

  return { parseText, mergeFields, scan, sampleImage };
})();

if (typeof module !== 'undefined') module.exports = ReceiptCapture;
