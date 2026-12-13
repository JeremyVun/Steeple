// Parse from the right so a unit stays with the street and a five-digit house number stays out of the ZIP.
export function splitAddress(address = '', suburb = '') {
  const parts = String(address).split(',').map(part => part.trim()).filter(Boolean);
  if (/^(?:United States(?: of America)?|USA|US)$/i.test(parts.at(-1))) parts.pop();
  if (parts.length < 2) return { addressLine: String(address).trim(), suburb, postcode: '' };

  const tail = parts.pop();
  const zip = /\b(\d{5})(?:-\d{4})?$/.exec(tail);
  let town = tail.slice(0, zip?.index).trim();
  if (!town && parts.length > 1) town = parts.pop();
  if (/^[A-Z]{2}$/i.test(town) && parts.length > 1) town = parts.pop();
  else town = town.replace(/\s+(?:DC|VA|MD|WV)$/i, '');
  return { addressLine: parts.join(', '), suburb: suburb || town, postcode: zip?.[1] ?? '' };
}
