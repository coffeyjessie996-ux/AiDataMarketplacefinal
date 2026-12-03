import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyScoutItem, summarizeScoutItems } from '../src/services/opportunity-scout.ts';
const base = { id:'1', source:'Remote OK', title:'Data annotation specialist', company:'Example', description:'AI model evaluation and data labeling tasks', url:'https://remoteok.com/remote-jobs/1', postedAt:'2026-12-03T10:00:00Z', compensation:'Not disclosed', type:'remote-role' };
test('scout categorizes relevant paid work and never invents economics',()=>{const item=classifyScoutItem(base);assert.equal(item.category,'Data labeling & AI evaluation');assert.equal(item.economics.status,'not_established');assert.match(item.economics.note,/No verified buyer price/);});
test('repeat signal means multiple listings in this scan, not recurring demand over time',()=>{const groups=summarizeScoutItems([base,{...base,id:'2',title:'AI trainer'}]);assert.equal(groups[0].listingCount,2);assert.match(groups[0].repeatSignal,/persistence over time not yet established/);});
test('source evidence and application links are preserved',()=>{const item=classifyScoutItem(base);assert.equal(item.evidence.sourceUrl,base.url);assert.equal(item.url,base.url);});
