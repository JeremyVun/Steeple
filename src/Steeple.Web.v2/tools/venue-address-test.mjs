import assert from 'node:assert/strict';
import { splitAddress } from '../src/ui/host/listing/address.js';

for (const [label, addressLine, suburb, postcode] of [
  ['18 Church Street, Vienna 22180', '18 Church Street', 'Vienna', '22180'],
  ['25 W Market St, Leesburg, VA 20176', '25 W Market St', 'Leesburg', '20176'],
  ['12345 Main St, Unit 2, Vienna VA 22180-0001', '12345 Main St, Unit 2', 'Vienna', '22180'],
  ['400 S Maple Ave, Falls Church, VA, United States', '400 S Maple Ave', 'Falls Church', ''],
  ['12 A St, Washington, DC 20001', '12 A St', 'Washington', '20001'],
  ['18 Church Street', '18 Church Street', '', ''],
]) {
  assert.deepEqual(splitAddress(label), { addressLine, suburb, postcode }, label);
}
