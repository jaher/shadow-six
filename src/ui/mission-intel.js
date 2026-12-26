/**
 * Short dispatches for the loading screen. Each line groups related orders in
 * the briefing. Map references identify fixed landmarks in the authored level,
 * never a live patrol, a hidden passage or the route used by a solution.
 * @module ui/mission-intel
 */

const files = {
  m00: ['fuel_depot', 'A river separates the training ground from a fortified fuel depot.',
    'Cross the river and destroy the depot', 'Bring the team back to the north-west'],
  m01: ['relay_hut', 'A coastal relay carries German signals traffic. The detachment guarding it expects trouble from the sea.',
    'Destroy the relay station'],
  m02: ['depot_a', 'Fuel stockpiled beside the Lofoten fish-oil works is keeping the occupation on the move.',
    'Destroy the fuel depot', 'Drive the truck out through the south-east gate'],
  m03: ['dam_charge bunker_charge', 'The Sysen dam powers the plant in the valley below. Its crest carries the only road across the gorge.',
    'Destroy the surveillance bunker', 'Bring down the dam', 'Escape in the truck to the north'],
  m04: ['villa_steps drop', 'A requisitioned villa houses the staff directing the hunt for the Norwegian resistance.',
    'Recover the air-dropped equipment', 'Demolish the German headquarters', 'Get everyone aboard the patrol boat'],
  m05: ['radar g3_barracks', 'The radar on Herdla watches the approaches to the North Sea. A convoy needs a gap in that coverage.',
    'Destroy the radar on the summit', 'Demolish the barracks', 'Fly out in the autogyro'],
  m06: ['leopold_charge', 'A heavy railway gun has been shelling the northern valleys from a camp on the tundra.',
    'Silence the Leopold railway gun'],
  m07: ['u1_charge u2_charge', 'Two U-boats have returned to Arendal between Atlantic patrols. Catch them in their pens.',
    'Plant charges on both afterdecks', 'Row to the red buoy in the south-east'],
  m08: ['reservoir tank_a tank_b', 'A forward supply dump could keep the Afrika Korps rolling through the coming offensive.',
    'Burn the oil-barrel store', 'Destroy both fuel tanks', 'Demolish the water reservoir'],
  m09: ['comms wstore cp bunker', 'The desert command post at Bab el Qattara directs operations on the southern flank.',
    'Wreck the radio hut and aerial', 'Blow up the weapons store', 'Destroy the command post and bunker'],
  m10: ['pen_door store', 'A captured airman is being held at the airfield. Wreck both Stukas if time permits.',
    'Free Captain McRae', 'Destroy the bomb store', 'Fly everyone out in the Junkers'],
  m11: ['rig_w rig_e rig_nw rig_ne', 'Four drilling rigs stand between the palms at Maradah. The Axis is counting on the oil beneath them.',
    'Put all four rigs out of action', 'Take the half-track down the west road'],
  m12: ['jail_door', 'Our informer is locked in a courtyard in the old city. The rooftops offer a way in.',
    'Release the Informer from his cell', 'Reach the car on the south-east quay'],
  m13: ['bow_hit fuel_charge', 'A battleship in the locks at Le Havre threatens the invasion fleet. A midget submarine awaits a crew.',
    'Torpedo the bow of the battleship', 'Destroy the fuel tanks at the berth', 'Row to the red buoy in the south-west'],
  m14: ['g1 g2 g3 g4', 'The landing craft will be in range of the coastal batteries long before they reach the sand.',
    'Destroy all four coastal guns', 'Row the team out to the red buoy'],
  m15: ['eiffel_tower demo_truck', 'Paris has risen. The garrison has wired the bridges across the Seine for demolition.',
    'Disable the jammer and the bridge switch', 'Eliminate Kremer and ring the Bourdon', 'Blow the munitions truck and escape by boat'],
  m16: ['hq_point', 'Schleper walks in the garden of his headquarters each morning. Soon he will be leaving town for good.',
    'Eliminate Helmut Schleper', 'Destroy his headquarters', 'Take the van along the north-west road'],
  m17: ['plunger_w plunger_i plunger_e', 'The Maas crossing is wired to blow. One engineer reaching a detonator could stop the Allied advance.',
    'Stop all four engineers before they fire', 'Take the lorry south'],
  m18: ['pen', 'Five members of the resistance are due to be shot at first light. The hours of darkness are running out.',
    'Free Claude Gilbert and his four companions', 'Bring all five to the north-west lorry'],
  m19: ['A B C', 'Enemy armour is rolling across the very bridge we saved in September. This time it has to fall.',
    'Set charges at all three bridge markers', 'Escape by lorry on the south road'],
  m20: ['v2_w v2_m v2_e', 'Rockets stand ready on their pads at Oldenburg. The launch crews are working against the clock.',
    'Destroy the three V2 rockets', 'Row everyone downstream to the north'],
  m21: ['hq v2a v2b', 'Gundelfingen castle shelters a German headquarters and two long-range rockets.',
    'Demolish the headquarters', 'Destroy both V2 rockets', 'Drive the tank through the south-west gate'],
  b00: ['extraction', 'An exercise in silent capture, disguise and field equipment. The whole squad must return.',
    'Reach extraction with every commando'],
  e01: ['radio_set coupler', 'Italy has changed sides. A German intercept station is still at work among the dry stone walls of Puglia.',
    'Capture Steinmetz and seize the key tables', 'Blow up the mast coupling hut', 'Take the prisoner north in the lorry'],
  e02: ['cellar', 'A direction-finding team has taken over a palazzo above Naples. Captain Hollis is in the cellar.',
    'Secure the log and put out the searchlight', 'Free Hollis and bring Tonino', 'Enter the cistern on Via Alta'],
  e03: ['binder mast_charge', 'A listening station in a Bohemian riding school is hunting for the resistance wireless sets.',
    'Take the key tables from the riding hall', 'Bring down the main mast', 'Cross the Elbe on the ferry'],
  e04: ['archive df_hut', 'The intercept unit at Sainte-Barbe is preparing to move east with its archive of radio bearings.',
    'Take the archive from the chief’s office', 'Destroy the hut and both tracking lorries', 'Cross the spoil heap and descend'],
  e05: ['index callbook drawbridge', 'A fortified island station keeps the files of the German radio hunters. Grethe Holm is inside.',
    'Collect the card index and call-sign book', 'Reach Grethe and raise the drawbridge', 'Return with her to the boats in the cove'],
  e06: ['span sl_tower', 'The remnants of the Baltic station are leaving by rail. A sealed wagon is waiting on the waterfront.',
    'Send the wagon into the harbour', 'Silence the searchlight crew', 'Take Grethe across the ice to the boats'],
  e07: ['knap_sap hotel ridge_station', 'A convoy is resting at the summit hotel until dusk. The cable car is the way over the ridge.',
    'Recover the pack, rifle and type plates', 'Block the pass and capture Vering alive', 'Take him out by cable car'],
  e08: ['case gen_lever flak', 'Berlin has fallen. The men who ran the secret war are looking for passage out of Germany.',
    'Capture Ansbach and take the key case', 'Cut power and silence the flak position', 'Get Tonino, Grethe and Ansbach aboard'],
};

export function missionIntel(def) {
  const entry = files[def?.id];
  if (!entry) return { text: '', orders: [], marks: [] };
  const [refs, text, ...orders] = entry;
  const marks = refs.split(' ').map(id => {
    if (id === 'extraction') return def.extraction;
    for (const list of [def.markers, def.structures, def.interactables, def.items]) {
      const mark = list?.find(point => point.id === id);
      if (mark) return mark;
    }
    // The Paris demolition truck is a stationary store in the yard.
    return def.vehicles?.find(v => v.id === id);
  });
  return { text, orders, marks };
}
