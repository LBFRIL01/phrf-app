// Labels for the answers an owner gives on the application form, so the
// committee sees them in plain words. Used by the form and the review page.

export const DETAIL_SECTIONS: { key: string; title: string; fields: [string, string][] }[] = [
  { key: "owner", title: "Owner address", fields: [["address", "Address"], ["city", "City"], ["state", "State"], ["zip", "Zip"]] },
  { key: "boat", title: "Boat (as submitted)", fields: [
    ["hull_type", "Hull"], ["colors", "Hull / deck color"],
    ["name", "Boat name"], ["sail_number", "Sail number"], ["make", "Builder"], ["model", "Model"], ["year", "Year"],
    ["hull_number", "Hull number"], ["loa_ft", "LOA (ft)"], ["lwl_ft", "LWL (ft)"], ["beam_ft", "Beam (ft)"],
    ["draft_ft", "Draft (ft)"], ["displacement_lb", "Displacement (lb)"], ["home_port", "Location"],
  ] },
  { key: "rig", title: "Rig, keel and rudder", fields: [
    ["rig", "Rig"], ["plan", "Sail plan"], ["mast", "Mast height"], ["boom", "Boom length"], ["keel", "Keel"],
    ["keel_shape", "Keel shape"], ["rudder", "Rudder"], ["mast_height_ft", "Mast height above water (ft)"],
    ["I", "I (ft)"], ["J", "J (ft)"], ["P", "P (ft)"], ["E", "E (ft)"],
    ["mods_above", "Modified above the waterline"], ["mods_below", "Modified below the waterline"], ["mods_none", "No modifications"],
    ["modifications", "Modifications"],
  ] },
  { key: "sails", title: "Sails", fields: [
    ["largest_headsail_lp", "Largest headsail (% of J)"], ["headsail_year", "Headsail year"], ["headsail_maker", "Headsail built by"],
    ["headsails", "Other headsails"], ["roller_furling", "Roller furling"],
    ["spinnaker", "Spinnaker"], ["spinnaker_size", "Largest spinnaker (% of J)"], ["spinnaker_year", "Spinnaker year"],
    ["spinnaker_maker", "Spinnaker built by"], ["pole_length_ft", "Pole / sprit length (ft)"],
    ["mainsail", "Mainsail"], ["mainsail_year", "Mainsail year"], ["mainsail_maker", "Mainsail built by"],
  ] },
  { key: "engine", title: "Interior, engine and propeller", fields: [
    ["interior", "Interior"], ["engine", "Propulsion"], ["propeller", "Propeller"], ["blades", "Blades"],
  ] },
  { key: "payment", title: "Fee", fields: [["method", "Paid by"], ["reference", "Reference"]] },
  { key: "attestation", title: "Owner agreement", fields: [["agreed", "Agreed to the handbook statement"], ["name", "Signed by"], ["at", "Signed at"]] },
];

export const DETAIL_TEXT: [string, string][] = [
  ["prior_ratings", "Prior ratings from other fleets"],
  ["appeal_grounds", "Grounds for appeal"],
];
