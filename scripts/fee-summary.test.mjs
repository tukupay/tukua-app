import { test } from 'node:test';
import assert from 'node:assert/strict';
import { feeSummary } from '../src/screens/public/feeSummary.ts';
const base = { amount_kes: 135000, total_kes: 135150, tukua_charge_kes:150, bank_app_charge_kes:null };
test('inclusive prompt total and no zero bank line', () => {
  assert.deepEqual(feeSummary(base,'135000'), {bank:0,app:150,total:135150,estimated:false});
});
test('nested payer fees and wallet-absorbed fees', () => {
  const charges = { bank_charges:7, charges_paid_by:'payer' };
  assert.equal(feeSummary({...base, total_kes:135157,charges},'135000').bank,7);
  assert.equal(feeSummary({...base,charges:{...charges,charges_paid_by:'you'}},'135000').bank,0);
});
test('never continue on a stale or invalid quote', () => {
  assert.equal(feeSummary(base,'1000'),null);
  assert.equal(feeSummary({...base,problem:'Unavailable'},'135000'),null);
  assert.equal(feeSummary({...base,total_kes:null},'135000'),null);
});
test('flag estimates and handle legacy providers', () => {
  assert.equal(feeSummary({...base,charges:{available:false}},'135000').estimated,true);
  assert.equal(feeSummary({...base,bank_app_charge_kes:150,tukua_charge_kes:undefined},'135000').bank,150);
});
