import run, { options } from './check-in.js';

const fixture = JSON.parse(open('/data/load-data.json'));
if (fixture.users.length !== 1000 || Number(__ENV.LOAD_VUS || 1000) !== 1000) {
  throw new Error('The burst benchmark requires exactly 1,000 check-in VUs');
}

export { options };
export default run;
