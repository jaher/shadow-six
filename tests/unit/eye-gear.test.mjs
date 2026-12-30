// Exercise the eye choice on actual campaign actors, including the guests
// after they join. No imaginary loadouts, pickups or modified house rules.
import { MISSIONS } from '../../src/missions/index.js';
import { Commando } from '../../src/entities/commando.js';
import { FIRST_AID_DOSES, defaultInventory, firstAidCarrier } from '../../src/items.js';
import { ABILITIES } from '../../src/abilities/index.js';
import { heldItem } from '../../src/render/field-eye.js';
import { assert, test } from './lib.mjs';

const shown = {
  decoyDrop:'decoy', trap:'trap',
  knife:'knife', sniper:'no4_sniper', harpoon:'harpoon_gun', smg:'thompson',
  rifle:'lee_enfield', beretta:'beretta', syringe:'syringe', cutters:'wire_cutters',
  timeBomb:'time_bomb', remoteBomb:'remote_bomb', grenade:'mills_bomb',
  stone:'stone', cigarettes:'cig_pack',
};
const pistol = role => role==='spy'||role==='sapper' ? 'walther_p38' : 'colt1911';

export function assignedGear() {
  return MISSIONS.map(({id,campaign,commandos,firstAid})=>{
    // Same one-kit priority as Game._spawnUnitsG. No fallback extras
    // when the mission supplies an explicitly empty inventory.
    const medic=firstAidCarrier(commandos.map(c=>c.role));
    const roster=commandos.map(spawn=>{
      const {role}=spawn;
      let inventory=spawn.inventory ? {...spawn.inventory} : undefined;
      if(role===medic && inventory?.firstAid===undefined && firstAid!==false) {
        inventory={...(inventory||defaultInventory(role)),firstAid:FIRST_AID_DOSES};
      }
      const c=new Commando({...spawn,campaign,inventory});
      const kit=Object.fromEntries(c.inventory);
      const initial=spawn.joinsAt ? 'joinsAt' : spawn.jailed ? 'jailed' : spawn.hideout ? 'hideout' : 'field';
      const name=id+'/'+c.tag;
      const idle=heldItem(c);
      const holstered= c.has('sniperRifle') ? 'no4_sniper' : c.has('harpoon') ? 'harpoon_gun' :
        c.has('smg') ? 'thompson' : c.has('pistol') ? pistol(role) : null;
      assert.equal(idle,holstered,name+' idle');
      const actions={};
      for(const a of c.abilities) {
        const def=ABILITIES[a];
        assert.ok(!def.item || c.has(def.item),name+' lacks '+def.item);
        const want=a==='pistol' ? pistol(role) : shown[a]||null;
        const probe=overrides=>heldItem(Object.assign(Object.create(c),overrides));
        actions[a]=probe({currentActionId:a});
        assert.equal(actions[a],want,name+' action '+a);
        if(def.targeting!=='none' && def.targeting!=='self') {
          assert.equal(probe({pendingAbility:{def}}),want,name+' approach '+a);
          assert.equal(probe({readyTool:a}),want,name+' cursor '+a);
        }
        if(want) {
          assert.ok(def.item && kit[def.item]>0,name+' '+a+' unowned');
          assert.equal(probe({currentActionId:a,inventory:new Map()}),null,name+' empty '+a);
        }
      }
      for(const k of ['buried','vehicle','downed','carrying','pendingTransport','_climb','_ladder']) {
        assert.equal(heldItem(Object.assign(Object.create(c),{[k]:true})),null,name+' '+k);
      }
      assert.deepEqual(Object.fromEntries(c.inventory),kit,name+' read only');
      return {id:c.tag,role,initial,inventory:kit,idle,actions};
    });
    return {id,campaign,roster};
  });
}

test('Eyes show assigned kit only across the campaign and guest rosters',()=>{
  const maps=assignedGear();
  assert.equal(maps.length,31);
  const mapsWith=ability=>maps.filter(m=>m.roster.some(c=>c.actions[ability])).map(m=>m.id);
  assert.deepEqual(mapsWith('rifle'),['b00','e01','e04','e06','e08']);
  assert.deepEqual(mapsWith('beretta'),['b00','e05','e06','e08']);
  const rifleless=maps.find(m=>m.id==='e07').roster.find(c=>c.role==='driver');
  assert.ok(!('rifle' in rifleless.actions) && !('leeEnfield' in rifleless.inventory));
  const tonino=maps.find(m=>m.id==='e08').roster.find(c=>c.role==='tonino');
  assert.equal(tonino.initial,'joinsAt');
  assert.equal(tonino.actions.stone,'stone');
  assert.equal(tonino.actions.cigarettes,'cig_pack');
});
