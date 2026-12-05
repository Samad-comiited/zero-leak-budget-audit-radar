function readClaimsCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  let closedQuote = false;
  const source = text.replace(/^\uFEFF/, '');

  function finishField() {
    row.push(field.trim());
    field = '';
    closedQuote = false;
  }

  function finishRow() {
    finishField();
    if (row.some(Boolean)) rows.push(row);
    row = [];
  }

  for (let index = 0; index < source.length; index += 1) {
    const character = source[index];
    if (quoted) {
      if (character === '"' && source[index + 1] === '"') {
        field += '"';
        index += 1;
      } else if (character === '"') {
        quoted = false;
        closedQuote = true;
      } else {
        field += character;
      }
    } else if (character === ',') {
      finishField();
    } else if (character === '\r' || character === '\n') {
      if (character === '\r' && source[index + 1] === '\n') index += 1;
      finishRow();
    } else if (character === '"' && !field && !closedQuote) {
      quoted = true;
    } else if (!closedQuote && character !== '"') {
      field += character;
    } else if (character !== ' ' && character !== '\t') {
      throw new Error('The CSV contains an unexpected quote.');
    }
  }
  if (quoted) throw new Error('The CSV contains an unclosed quote.');
  if (field || row.length) finishRow();
  if (rows.length < 2) throw new Error('The CSV needs a header and at least one claim.');
  if (rows.length > 251) throw new Error('Import up to 250 claims at a time.');

  const header = rows.shift().map((name) => name.toLowerCase());
  if (new Set(header).size !== header.length ||
      !['merchant', 'reference', 'amount', 'date', 'category'].every((name) => header.includes(name))) {
    throw new Error('Use unique CSV headers for merchant, reference, amount, date, and category.');
  }

  return rows.map((fields, index) => {
    if (fields.length !== header.length) throw new Error('CSV row ' + (index + 2) + ' has the wrong number of fields.');
    const record = Object.fromEntries(header.map((name, column) => [name, fields[column]]));
    const { merchant, reference, amount, date, category, note } = record;
    return { merchant, reference, amount, date, category, note, receiptDate: record.receiptdate, receiptAmount: record.receiptamount };
  });
}

if (typeof module !== 'undefined') module.exports = { readClaimsCsv };
