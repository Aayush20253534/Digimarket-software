import {describe,expect,it} from "vitest";
import {businessTypeOptions,businessTypePatch,normalizeBusinessType} from "./business-types";
describe("business type taxonomy",()=>{
 it("preserves the historic label as a subtype while classifying aliases",()=>{
  expect(normalizeBusinessType("Cafe")).toEqual({businessType:"Food & Beverage",businessSubtype:"Cafe"});
  expect(normalizeBusinessType("Real estate business")).toEqual({businessType:"Real Estate & Property",businessSubtype:"Real estate business"});
  expect(normalizeBusinessType("Aquarium and Cryopractor")).toEqual({businessType:"Others",businessSubtype:"Aquarium and Cryopractor"});
  expect(normalizeBusinessType("No Enough Budget")).toEqual({businessType:"Others",businessSubtype:"No Enough Budget"});
  expect(normalizeBusinessType("New niche")).toEqual({businessType:"Others",businessSubtype:"New niche"});
  expect(normalizeBusinessType("")).toEqual({businessType:null,businessSubtype:null});
 });
 it("supports canonical choices and editable subdivision without reclassifying",()=>{
  expect(businessTypeOptions).toHaveLength(25);
  expect(normalizeBusinessType("Food & Beverage","Café")).toEqual({businessType:"Food & Beverage",businessSubtype:"Café"});
  expect(normalizeBusinessType("Others","Custom business")).toEqual({businessType:"Others",businessSubtype:"Custom business"});
  expect(businessTypePatch({}, {businessType:"Food & Beverage",businessSubtype:"Cafe"})).toEqual({});
  expect(businessTypePatch({businessType:"Food & Beverage"},{businessType:"Food & Beverage",businessSubtype:"Cafe"})).toEqual({businessType:"Food & Beverage",businessSubtype:"Cafe"});
  expect(businessTypePatch({businessSubtype:"Bakery"},{businessType:"Food & Beverage",businessSubtype:"Cafe"})).toEqual({businessType:"Food & Beverage",businessSubtype:"Bakery"});
  expect(businessTypePatch({businessType:"Technology & Software"},{businessType:"Food & Beverage",businessSubtype:"Cafe"})).toEqual({businessType:"Technology & Software",businessSubtype:null});
 });
});
