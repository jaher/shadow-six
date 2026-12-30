// The field rig and the first-person hands read the same task and the
// same successful handoff. Neither pose can complete the other's order.
import { collectStroke } from './trap-stroke.js';
import { ABILITIES } from '../abilities/registry.js';
import { placementPose } from '../render/eye-placement.js';

const observed=new WeakMap();

export function trapPose(out,unit,entity=null) {
  if (entity && entity.interactKind!=='trap') return null;
  return placementPose(out,unit,entity ? 'hand' : 'trap',entity || unit?.currentActionTarget);
}

// The last entry added for the setter is the one just issued. Snapshot
// it when the task starts so an older trap at the same point cannot pass.
function latest(unit) {
  const items=unit.world.interactables;
  for (let i=items.length-1;i>=0;i--) {
    const e=items[i];
    if (e.interactKind==='trap' && e.setter===unit && !e.removed) return e;
  }
  return null;
}

export function trapTransfer(unit) {
  const task=unit?.currentAction, id=unit?.currentActionId;
  if (!task || unit.role!=='sapper' || (id!=='trap' && id!=='hand')) return null;
  const old=observed.get(unit);
  if (old?.task===task) return old.item ? old : null;
  const pick=id==='hand';
  const entity=pick ? ABILITIES.hand?.approachPoint(unit,unit.currentActionTarget,unit.world) : null;
  if (pick && entity?.interactKind!=='trap') {
    observed.set(unit,{task});
    return null;
  }
  const rec={task,pick,entity,item:'trap',passed:false,at:0,
    before:unit.inventory.get('bearTrap') ?? 0, prior:pick ? null : latest(unit)};
  observed.set(unit,rec);
  return rec;
}

// Listen to ability:end. Completion can happen between two repaints.
export function recordTrap({unit,id,result}) {
  if (!unit || (id!=='trap' && id!=='hand')) return;
  const rec=observed.get(unit);
  if (!rec?.item || rec.pick!==(id==='hand')) return;
  observed.delete(unit);
  if (result!=='done' || rec.task.t<rec.task.dur-1e-9) return;
  const n=unit.inventory.get('bearTrap') ?? 0;
  if (rec.pick) {
    if (!rec.entity.removed || n!==rec.before+1) return;
  } else {
    const born=latest(unit);
    if (!born || born===rec.prior || n!==rec.before-1) return;
    rec.entity=born;
  }
  rec.at=unit.world.time;
  if (rec.pick) collectStroke(rec);
  rec.passed=true;
}
