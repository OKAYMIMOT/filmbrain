const assert = require('assert'); const { parseScript } = require('./script');
const s = parseScript(`INT. DINER - NIGHT\n\nMAYA sits alone.\n\nMAYA\nCoffee, please.\n\nEXT. PARKING LOT - DAWN\n\nA truck idles.\n\nJOE (V.O.)\nMove it.\n`);
assert.equal(s.length, 2); assert.equal(s[0].tod, 'NIGHT'); assert.equal(s[0].characters[0], 'MAYA');
assert.equal(s[1].location, 'PARKING LOT'); assert.ok(s[1].characters.includes('JOE'));
console.log('script parser OK');
