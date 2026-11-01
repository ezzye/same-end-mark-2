import assert from 'node:assert/strict';
import {markerEvidence} from './experimental-paced-evidence.mjs';
const point=(source,flash,tone)=>({lastNegative:{at:tone-20,readStart:tone-21},firstPositive:{at:tone,audioTime:source}});
const report={calibration:{fftWindowMs:42.67},toneTransitions:[point(2,1000,1010),point(18,17000,17020)],final:{flashes:[{mediaTime:2,expected:1000,associationError:0,confident:true},{mediaTime:18,expected:17000,associationError:0,confident:true}]}};
const result=markerEvidence(report);assert.equal(result.status,'inconclusive');assert(result.driftIntervalMs[0]<-50&&result.driftIntervalMs[1]>50);
report.toneTransitions[1]=point(18,17000,17300);assert.equal(markerEvidence(report).status,'fail');
report.final.flashes[0].associationError=1;assert.equal(markerEvidence(report).status,'inconclusive');
console.log('marker uncertainty fail-closed checks passed');
