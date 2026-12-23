import test from 'node:test'
import assert from 'node:assert/strict'
import { countryCodeFromPhone, formatNow, isValidTimezone, resolveTimezone } from '../src/timezone.js'

test('countryCodeFromPhone mengambil kode negara terpanjang', () => {
  assert.equal(countryCodeFromPhone('+62 819-1009-4713'), '62')
  assert.equal(countryCodeFromPhone('8801712345678'), '880') // Bangladesh, bukan 8
  assert.equal(countryCodeFromPhone('14155550100'), '1')
  assert.equal(countryCodeFromPhone(''), null)
})

test('resolveTimezone memakai config, lalu kode negara, lalu sistem', () => {
  assert.equal(resolveTimezone({ explicit: 'Asia/Makassar', phone: '6281234567890' }), 'Asia/Makassar')
  assert.equal(resolveTimezone({ phone: '6281234567890' }), 'Asia/Jakarta')
  assert.equal(resolveTimezone({ explicit: 'Bukan/Zone', phone: '8181234567' }), 'Asia/Tokyo')
  assert.ok(isValidTimezone(resolveTimezone({ phone: '' })))
})

test('formatNow menampilkan hari, tanggal, jam, dan zona Indonesia', () => {
  const text = formatNow('Asia/Jakarta', new Date('2026-12-18T02:00:00Z'))
  assert.match(text, /Jumat, 18 Desember 2026/)
  assert.match(text, /09\.00/)
  assert.match(text, /WIB/)
})
