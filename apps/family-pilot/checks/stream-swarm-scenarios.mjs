// Rooms worth trying whenever a stream setting changes (ADR-126). Used by the tests and by the report.
import {room} from './stream-swarm-sim.mjs';

const quietPhone={upBps:1_000_000,downBps:10_000_000,serves:false};
const laptop=(id,extra={})=>({id,device:'laptop',upBps:5_000_000,downBps:30_000_000,joinAt:61_000,...extra});
const weakSharer={upBps:1_500_000};

/** name -> (seed) -> what to pass to simulate(). The sharer here can feed about three viewers on its own. */
export const scenarios={
  'one viewer':seed=>({people:room({laptops:1,seed}),source:weakSharer}),
  '3 laptops':seed=>({people:room({laptops:3,seed}),source:weakSharer}),
  '6 laptops':seed=>({people:room({laptops:6,seed}),source:weakSharer}),
  '20 laptops':seed=>({people:room({laptops:20,seed}),source:weakSharer}),
  '50 laptops':seed=>({people:room({laptops:50,seed}),source:weakSharer}),
  'stream just started':seed=>({people:room({laptops:6,joinFromMs:3000,seed}),source:weakSharer}),
  'late joiner':seed=>({people:[...room({laptops:5,seed}),laptop('late',{joinAt:150_000})],source:weakSharer}),
  'two leave':seed=>({people:room({laptops:6,seed}).map((p,i)=>i<2?{...p,leaveAt:150_000}:p),source:weakSharer}),
  'one fragment in ten lost':seed=>({people:room({laptops:6,seed}),source:weakSharer,lossRate:0.1}),
  '6 phones that share':seed=>({people:room({phones:6,seed}),source:weakSharer}),
  '2 laptops, 4 phones that only receive':seed=>({people:room({laptops:2,phones:4,phone:quietPhone,seed}),source:weakSharer}),
  'slow uploads all round':seed=>({people:room({laptops:6,laptop:{upBps:700_000,downBps:20_000_000},seed}),source:{upBps:1_000_000}}),
  '720p':seed=>({video:'video720',people:room({laptops:6,laptop:{upBps:10_000_000,downBps:50_000_000},seed}),source:{upBps:6_000_000}}),
  'one viewer whose connection drops out':seed=>({people:[...room({laptops:4,seed}),
    laptop('bursty',{downBps:6_000_000,dip:{fromMs:100_000,everyMs:70_000,forMs:32_000,downBps:30_000}})],source:{upBps:3_000_000}}),
  'one viewer too slow for the picture':seed=>({people:[...room({laptops:4,seed}),laptop('slow',{upBps:1_000_000,downBps:350_000})],source:{upBps:3_000_000}}),
  // Rooms that are expected to struggle. They are here to show that the struggle is reported, not hidden.
  '12 phones that only receive':seed=>({people:room({phones:12,phone:quietPhone,seed}),source:weakSharer}),
  '2 laptops, 10 phones that only receive':seed=>({people:room({laptops:2,phones:10,phone:quietPhone,seed}),source:weakSharer}),
};
export const seeds=[1,2,3];
