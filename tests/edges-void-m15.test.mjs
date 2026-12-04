/** GPU apron edge-void check for m15 "Paris Burning" (matches tests/edges-void-m01.test.mjs). */
// (art pass 1: imported a `runEdgesVoid` that tests/edges-void-lib.mjs never exported, so the test failed at import
// and checked nothing; now the lib's voidCheck, like every other mission's edges-void test)
import { voidCheck } from './edges-void-lib.mjs';
export { TIMEOUT as timeout } from './edges-void-lib.mjs';

export default (page, t) => voidCheck(page, t, 'm15');
