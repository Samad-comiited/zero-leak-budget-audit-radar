const ReceiptCapture = (() => {
  const allowedFormats = new Set(['image/png', 'image/jpeg', 'image/webp']);
  const currency = '(?:₹|INR\\b|Rs\\.?\\b|Re\\.\\s*)';
  const digits = '(?:\\d{1,3}(?:,\\s*\\d{2,3})+|\\d{1,10})(?:\\.\\d{1,2})?';
  const exactAmount = new RegExp('^(?:' + currency + '\\s*)?(' + digits + ')(?![\\d.,])', 'i');
  const currencyAmount = new RegExp('^' + currency + '\\s*' + digits + '$', 'i');
  const isolatedNumber = new RegExp('^(?:' + currency + '\\s*)?' + digits + '$', 'i');
  const labelledAmount = [
    /\b(?:grand total|total amount paid|amount paid|paid amount|total paid|paid successfully)\b/i,
    /\b(?:net (?:amount|payable)|total (?:amount|payable)|amount payable)\b/i,
    /\b(?:total|amount due|total due|amount)\b/i,
  ];
  const paymentScreen = /\b(?:upi|utr|payment successful|payment completed|money sent|paid to)\b/i;
  const banksAndApps = /^(?:google pay|gpay|phonepe|paytm|bhim|upi|transacted via|bank account|payment successful|payment completed|transaction details|powered by|money sent)(?:\b|$)/i;
  const fieldsToReview = ['merchant', 'amount', 'date', 'reference'];
  let loadingLibrary;

  function isoDate(value) {
    const text = String(value ?? '').trim();
    let year;
    let month;
    let day;
    const iso = text.match(/\b(20\d{2})[./-](\d{1,2})[./-](\d{1,2})\b/);
    const dmy = text.match(/\b(\d{1,2})[./-](\d{1,2})[./-](20\d{2}|\d{2})\b/);
    const dayFirst = text.match(/\b(\d{1,2})(?:st|nd|rd|th)?[\s-]+([a-z]{3,9})[\s,-]+(20\d{2})\b/i);
    const monthFirst = text.match(/\b([a-z]{3,9})[\s-]+(\d{1,2})(?:st|nd|rd|th)?[\s,-]+(20\d{2})\b/i);
    if (iso) [, year, month, day] = iso;
    else if (dmy) {
      [, day, month, year] = dmy;
      if (year.length === 2) year = '20' + year;
    } else if (dayFirst) [, day, month, year] = dayFirst;
    else if (monthFirst) [, month, day, year] = monthFirst;
    else return '';

    if (/[a-z]/i.test(month)) {
      month = String('jan feb mar apr may jun jul aug sep oct nov dec'.split(' ').indexOf(month.slice(0, 3).toLowerCase()) + 1);
    }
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

  function readAmount(lines, isPayment) {
    for (const label of labelledAmount) {
      const matches = new Set();
      for (const [index, line] of lines.entries()) {
        if (/\b(?:sub[\s-]?total|tax total|discount|savings|reward|cashback|balance|tip|refunded|change)\b/i.test(line)) continue;
        const match = line.match(label);
        if (!match) continue;
        const tail = line.slice(match.index + match[0].length).replace(/^[\s:=-]+(?:\([^)]{1,30}\)\s*)?/, '')
          .replace(/^\([^)]{1,30}\)\s*/, '');
        const amount = (tail || lines[index + 1] || '').match(exactAmount);
        if (amount) {
          const parsed = amountText(amount[1]);
          if (parsed) matches.add(parsed);
        }
      }
      if (matches.size) return matches.size === 1 ? [...matches][0] : '';
    }
    const standalone = lines.filter((line) => currencyAmount.test(line) ||
      (isPayment && /\.\d{2}$/.test(line) && isolatedNumber.test(line)));
    const amounts = [...new Set(standalone.map(amountText).filter(Boolean))];
    return amounts.length === 1 ? amounts[0] : '';
  }

  function referenceText(value) {
    const text = String(value ?? '').trim().replace(/^[:#=–-]+\s*/, '');
    if (!text || /@|[*•…]/u.test(text)) return '';
    const compact = text.replace(/\s/g, '');
    if (/^\d{8,24}$/.test(compact)) return compact;
    if (/^[\dOoIl]{12}$/.test(compact) && compact.replace(/[OoIl]/g, '').length >= 8) {
      return compact.replace(/[Oo]/g, '0').replace(/[Il]/g, '1');
    }
    const token = text.match(/^[a-z0-9][a-z0-9/_-]{3,63}(?=$|[\s.,;])/i)?.[0];
    return token && /\d/.test(token) ? token : '';
  }

  function readReference(lines, isPayment) {
    const labels = [
      /^(?:(?:upi|bank)\s*(?:transaction\s*)?(?:ref(?:erence)?(?:\s*(?:no\.?|number|id))?|id)|utr(?:\s*(?:no\.?|number|id))?|rrn(?:\s*(?:no\.?|number))?)\b/i,
      /^(?:(?:payment|transaction)(?:\s*(?:ref(?:erence)?|id))(?:\s*(?:no\.?|number))?|reference(?:\s*(?:no\.?|number|id))?|ref(?:\s*(?:no\.?|number))?)\b/i,
    ];
    for (const label of labels) {
      for (const [index, line] of lines.entries()) {
        const match = line.match(label);
        if (!match) continue;
        if (/^transaction id\b/i.test(line) && !isPayment) continue;
        const raw = line.slice(match[0].length).replace(/^[\s:=-]+/, '');
        const reference = referenceText(raw || lines[index + 1]);
        if (reference) return reference;
      }
    }
    return '';
  }

  function looksLikeMerchant(line) {
    return !banksAndApps.test(line) && /\p{L}{2}/u.test(line) && !isoDate(line) &&
      !/^(?:receipt|invoice|tax invoice|cash memo|bill|gstin|gst|date|amount|total|fare|tax|utr|rrn|from|upi|to|payment|bank)(?:\s|[:.-]|$)/i.test(line) &&
      !/@|₹|\b(?:a\/c|account no|transaction id|reference no)\b/i.test(line);
  }

  function readMerchant(lines, isPayment) {
    for (const [index, line] of lines.entries()) {
      const match = line.match(/^(?:paid to|sent to|payee|merchant(?: name)?|vendor|billed by)\b\s*[:=-]?\s*/i)
        || (isPayment ? line.match(/^to\s*[:=-]?\s*/i) : null);
      if (!match) continue;
      const candidate = line.slice(match[0].length).trim() || lines[index + 1] || '';
      if (looksLikeMerchant(candidate)) return candidate;
    }
    if (isPayment) {
      const heading = lines.findIndex((line) => /^(?:payment successful|payment completed|money sent)\b/i.test(line));
      const nearHeading = heading >= 0 ? lines.slice(heading + 1, heading + 4).find(looksLikeMerchant) : null;
      if (nearHeading) return nearHeading;
    }
    return lines.find(looksLikeMerchant) || '';
  }

  function parseText(text, confidence = null) {
    const lines = String(text ?? '').normalize('NFKC').split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    const isPayment = paymentScreen.test(text);
    const labelledDate = lines.find((line) =>
      /\b(?:receipt date|transaction date|invoice date|payment date|paid on|^date)\b/i.test(line) && isoDate(line));
    const date = isoDate(labelledDate || lines.find((line) => !/\b(?:due|expiry)\b/i.test(line) && isoDate(line)));
    return {
      merchant: readMerchant(lines, isPayment).slice(0, 120),
      amount: readAmount(lines, isPayment),
      date,
      reference: readReference(lines, isPayment),
      category: '', confidence,
    };
  }

  function mergeFields(local, suggested) {
    const vision = {
      merchant: suggested?.merchant || '',
      amount: amountText(suggested?.amount),
      date: isoDate(suggested?.date),
      reference: referenceText(String(suggested?.reference ?? '')),
    };
    const fields = { category: suggested?.category || '', confidence: local?.confidence ?? null };
    for (const key of fieldsToReview) fields[key] = vision[key] || local?.[key] || '';
    const conflicts = fieldsToReview.flatMap((key) => {
      const left = local?.[key];
      const right = vision[key];
      if (!left || !right) return [];
      const normalize = (value) => value.toLowerCase().replace(/[\s.,-]/g, '');
      return normalize(left) !== normalize(right) ? [{ key, local: left, ai: right }] : [];
    });
    return { fields, conflicts };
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

  function resized(source, scale) {
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(source.width * scale));
    canvas.height = Math.max(1, Math.round(source.height * scale));
    const context = canvas.getContext('2d');
    context.imageSmoothingQuality = 'high';
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(source, 0, 0, canvas.width, canvas.height);
    return canvas;
  }

  async function prepare(image) {
    if (!(image instanceof Blob)) return image;
    if (!allowedFormats.has(image.type) || image.size > 10000000 || !image.size) {
      throw new Error('Choose a PNG, JPEG, or WebP image under 10 MB.');
    }
    let bitmap;
    try {
      bitmap = await createImageBitmap(image);
      const maxSide = Math.max(bitmap.width, bitmap.height);
      const scale = Math.min(2600 / maxSide, Math.max(1, Math.min(2.5, 950 / maxSide)));
      return resized(bitmap, scale);
    } catch {
      throw new Error('The image could not be opened. Try a PNG, JPEG, or WebP.');
    } finally {
      bitmap?.close();
    }
  }

  function visionPayload(canvas) {
    let image = resized(canvas, Math.min(1, 2000 / Math.max(canvas.width, canvas.height)));
    for (const quality of [.86, .76, .66, .58]) {
      const jpeg = image.toDataURL('image/jpeg', quality);
      if (jpeg.length < 850000) return jpeg;
      image = resized(image, .82);
    }
    return '';
  }

  function enhance(source, normalizeContrast = false) {
    const canvas = resized(source, 1);
    const context = canvas.getContext('2d', { willReadFrequently: true });
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
    const { data } = pixels;
    const luminance = (index) => Math.round((data[index] * 77 + data[index + 1] * 150 + data[index + 2] * 29) / 256);
    const histogram = new Uint32Array(256);
    let samples = 0;
    let dark = 0;
    for (let index = 0; index < data.length; index += 16) {
      const value = luminance(index);
      histogram[value] += 1;
      samples += 1;
      if (value < 112) dark += 1;
    }
    const inverted = dark > samples * .60;
    if (!inverted && !normalizeContrast) return source;
    const quantile = (fraction) => {
      let count = 0;
      for (let value = 0; value < histogram.length; value += 1) {
        count += histogram[value];
        if (count >= samples * fraction) return value;
      }
      return 255;
    };
    const low = quantile(.02);
    const high = quantile(.98);
    const contrast = normalizeContrast && high - low > 16;
    for (let index = 0; index < data.length; index += 4) {
      let tone = luminance(index);
      if (contrast) tone = Math.max(0, Math.min(255, (tone - low) * 255 / (high - low)));
      if (inverted) tone = 255 - tone;
      data[index] = data[index + 1] = data[index + 2] = tone;
    }
    context.putImageData(pixels, 0, 0);
    return canvas;
  }

  function rank(fields) {
    return (fields.amount ? 3 : 0) + (fields.reference ? 3 : 0) +
      (fields.merchant ? 1 : 0) + (fields.date ? 1 : 0) + (fields.confidence || 0);
  }

  async function scan(canvas, onProgress) {
    const { createWorker, PSM } = await loadLibrary();
    const root = new URL('/ocr-assets/', window.location.origin);
    let worker;
    let failWorker;
    const failure = new Promise((_, reject) => { failWorker = reject; });
    const initialization = createWorker('eng', 1, {
      workerPath: new URL('worker.min.js', root).href, corePath: root.href, langPath: root.href.slice(0, -1),
      workerBlobURL: false, logger: onProgress, errorHandler: (error) => failWorker(error),
    });
    const recognize = async (source, mode) => {
      await worker.setParameters({ tessedit_pageseg_mode: mode });
      const { data } = await worker.recognize(source);
      const text = data.text.trim();
      return { text, fields: parseText(text, Number.isFinite(data.confidence) ? data.confidence / 100 : null) };
    };
    let timeoutId;
    const timeout = new Promise((_, reject) => {
      timeoutId = setTimeout(() => reject(new Error('The scan took too long. Try a clearer or cropped image.')), 25000);
    });
    try {
      worker = await Promise.race([initialization, timeout, failure]);
      const initial = await Promise.race([recognize(enhance(canvas), PSM.AUTO), timeout, failure]);
      if (rank(initial.fields) >= 8.75) return initial;
      const retry = await Promise.race([recognize(enhance(canvas, true), PSM.SPARSE_TEXT), timeout, failure]);
      const best = rank(retry.fields) > rank(initial.fields) ? retry : initial;
      const other = best === retry ? initial : retry;
      const combined = { ...best.fields };
      for (const key of fieldsToReview) combined[key] ||= other.fields[key];
      return { text: best.text || other.text, fields: combined };
    } finally {
      clearTimeout(timeoutId);
      if (worker) await worker.terminate();
      else initialization.then((lateWorker) => lateWorker.terminate()).catch(() => {});
    }
  }

  function sampleImage() {
    const canvas = document.createElement('canvas');
    canvas.width = 960;
    canvas.height = 560;
    const context = canvas.getContext('2d');
    context.fillStyle = '#202530';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = '#fff';
    context.font = 'bold 44px Arial';
    context.fillText('Payment successful', 64, 94);
    context.font = '36px Arial';
    context.fillText('Paid to', 64, 158);
    context.fillText('Metro Rail', 64, 216);
    context.fillText('INR 420.00', 64, 280);
    context.fillText('5 December 2026, 10:42 AM', 64, 348);
    context.fillText('UPI transaction ID', 64, 416);
    context.fillText('6205103312', 64, 478);
    return canvas;
  }

  return { parseText, mergeFields, scan, prepare, visionPayload, sampleImage };
})();

if (typeof module !== 'undefined') module.exports = ReceiptCapture;
