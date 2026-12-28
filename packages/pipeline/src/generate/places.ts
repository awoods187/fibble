import { drawTexts } from './eras';

/**
 * Places for lies (ADR 0018), the same fix as time frames (ADR 0017). Told to look beyond
 * Europe, the model set most lies in regions the truths rarely mention, so the setting gave the
 * lie away. Each lie's region is now drawn from the batch's own truths.
 */

export const REGIONS = [
  'unplaced',
  'britain-ireland',
  'europe',
  'us-canada',
  'latin-america',
  'africa',
  'asia',
  'oceania',
] as const;
export type Region = (typeof REGIONS)[number];

/**
 * Names that place a statement: countries, nationalities, US states and well-known cities.
 * Matching is case-sensitive, and the earliest, longest name wins, so "New Mexico" beats
 * "Mexico". Names that are often something else (Turkey, Java, Chad, Jordan, Georgia, Darwin,
 * Guinea pigs) are left out or need a longer form.
 */
const NAMES: Record<Exclude<Region, 'unplaced'>, string> = {
  'britain-ireland':
    'Britain|British|United Kingdom|UK|England|English|Scotland|Scottish|Scots|Wales|Welsh|' +
    'Ireland|Irish|London|Londoner|Manchester|Liverpool|Birmingham|Leeds|Sheffield|Bristol|' +
    'Oxford|Cambridge|Edinburgh|Glasgow|Aberdeen|Dundee|Cardiff|Swansea|Belfast|Dublin|County Cork|' +
    'Galway|York|Yorkshire|Lancashire|Cornwall|Cornish|Devon|Dorset|Somerset|Sussex|Surrey|' +
    'Essex|Norfolk|Suffolk|Lincolnshire|Nottingham|Nottinghamshire|Derbyshire|Cumbria|' +
    'Northumberland|Gloucestershire|Wiltshire|Hampshire|Shropshire|Cheshire|Staffordshire|' +
    'Warwickshire|Leicester|Brighton|Blackpool|Wimbledon|Wembley|Newcastle|Norwich|Shetland|Orkney|Hebrides|Hebridean|' +
    'Isle of Man|Manx|Channel Islands|Guernsey|Thames',
  europe:
    'Europe|European|France|French|Paris|Parisian|Lyon|Marseille|Bordeaux|Brittany|Normandy|' +
    'Germany|German|Berlin|Munich|Hamburg|Cologne|Bavaria|Bavarian|Prussia|Prussian|Saxony|' +
    'Austria|Austrian|Vienna|Viennese|Salzburg|Switzerland|Swiss|Zurich|Geneva|Italy|Italian|' +
    'Rome|Roman|Venice|Venetian|Florence|Milan|Naples|Turin|Sicily|Sicilian|Sardinia|Tuscany|' +
    'Spain|Spanish|Madrid|Barcelona|Seville|Catalonia|Catalan|Basque|Portugal|Portuguese|' +
    'Lisbon|Porto|Netherlands|Dutch|Amsterdam|Rotterdam|Belgium|Belgian|Brussels|Antwerp|Ghent|' +
    'Luxembourg|Denmark|Danish|Copenhagen|Sweden|Swedish|Stockholm|Gothenburg|Norway|Norwegian|' +
    'Oslo|Bergen|Svalbard|Finland|Finnish|Helsinki|Iceland|Icelandic|Reykjavik|Reykjavík|' +
    'Greenland|Faroe|Poland|Polish|Warsaw|Krakow|Kraków|Czech|Czechoslovakia|Prague|Bohemia|' +
    'Slovakia|Slovak|Slovenia|Slovenian|Hungary|Hungarian|Budapest|Romania|Romanian|Bucharest|' +
    'Transylvania|Bulgaria|Bulgarian|Greece|Greek|Athens|Athenian|Crete|Croatia|Croatian|' +
    'Serbia|Serbian|Belgrade|Bosnia|Bosnian|Albania|Albanian|Macedonia|Montenegro|Kosovo|' +
    'Yugoslavia|Malta|Maltese|Cyprus|Estonia|Estonian|Tallinn|Latvia|Latvian|Riga|Lithuania|' +
    'Lithuanian|Vilnius|Belarus|Ukraine|Ukrainian|Kyiv|Odesa|Moldova|Russia|Russian|Soviet|' +
    'Moscow|St Petersburg|Saint Petersburg|Siberia|Siberian|Monaco|Andorra|Liechtenstein|' +
    'San Marino|Vatican|Scandinavia|Scandinavian|Alps|Alpine|Heidelberg|Frankfurt|Stuttgart|Leipzig|' +
    'Dresden|Nuremberg|Basel|Bern|Innsbruck|Strasbourg|Toulouse|Verona|Pisa|Bologna|Genoa|' +
    'Palermo|Granada|Valencia|Bilbao|Bruges|Malmö|Uppsala|Trondheim|Gdańsk|Gdansk|Zagreb|' +
    'Dubrovnik|Ljubljana|Bratislava|Thessaloniki|Novgorod|Kazan|Lake Baikal|Vladivostok',
  'us-canada':
    'United States|US|U.S.|USA|America|American|Native American|New York|New Yorker|Los Angeles|' +
    'Chicago|Boston|Philadelphia|San Francisco|Seattle|Detroit|Houston|Dallas|Atlanta|' +
    'Miami|New Orleans|Las Vegas|Denver|Portland|Baltimore|Cleveland|Cincinnati|Pittsburgh|' +
    'Milwaukee|Minneapolis|St. Louis|St Louis|Hollywood|Broadway|Brooklyn|Manhattan|' +
    'New England|Midwest|Alabama|Alaska|Alaskan|Arizona|Arkansas|California|Californian|' +
    'Colorado|Connecticut|Delaware|Florida|Hawaii|Hawaiian|Idaho|Illinois|Indiana|Iowa|Kansas|' +
    'Kentucky|Louisiana|Maine|Maryland|Massachusetts|Michigan|Minnesota|Mississippi|Missouri|' +
    'Montana|Nebraska|Nevada|New Hampshire|New Jersey|New Mexico|North Carolina|South Carolina|' +
    'North Dakota|South Dakota|Ohio|Oklahoma|Oregon|Pennsylvania|Rhode Island|Tennessee|Texas|' +
    'Texan|Utah|Vermont|Virginia|West Virginia|Washington|Wisconsin|Wyoming|Canada|Canadian|' +
    'Toronto|Montreal|Vancouver|Ottawa|Calgary|Winnipeg|Quebec|Québec|Ontario|Manitoba|' +
    'Saskatchewan|Alberta|British Columbia|Nova Scotia|New Brunswick|Newfoundland|Yukon|Nunavut|Honolulu|Tucson|Phoenix, Arizona|San Diego|San Antonio|' +
    'San Jose|Sacramento|Orlando|Tampa|Nashville|Memphis|Salt Lake City|Kansas City|' +
    'Indianapolis|Buffalo, New York|Tacoma|Spokane|Anchorage|Santa Fe|Albuquerque|Bronx|' +
    'Long Island|Harvard|Yale|Princeton|Mojave|Appalachian|Rocky Mountains|Edmonton|Halifax',
  'latin-america':
    'Latin America|Latin American|South America|South American|Central America|' +
    'Central American|Caribbean|West Indies|West Indian|Mexico|Mexican|Mexico City|Oaxaca|' +
    'Yucatán|Yucatan|Aztec|the Maya|Mayan|Guatemala|Guatemalan|Belize|Honduras|Honduran|' +
    'El Salvador|Salvadoran|Nicaragua|Nicaraguan|Costa Rica|Costa Rican|Panama|Panamanian|Cuba|' +
    'Cuban|Havana|Jamaica|Jamaican|Haiti|Haitian|Dominican Republic|Puerto Rico|Puerto Rican|Trinidad|' +
    'Barbados|Bahamas|Bermuda|Colombia|Colombian|Bogotá|Bogota|Medellín|Venezuela|Venezuelan|' +
    'Caracas|Ecuador|Ecuadorian|Quito|Galápagos|Galapagos|Peru|Peruvian|Lima|Cusco|Inca|' +
    'Bolivia|Bolivian|La Paz|Brazil|Brazilian|Rio de Janeiro|São Paulo|Sao Paulo|Bahia|Amazon River|Amazon rainforest|Amazonian|' +
    'Paraguay|Paraguayan|Uruguay|Uruguayan|Montevideo|Argentina|Argentine|Argentinian|' +
    'Buenos Aires|Patagonia|Patagonian|Chile|Chilean|Santiago|Valparaíso|Valparaiso|Guyana|' +
    'Suriname|French Guiana|Andes|Andean|Falkland|Acapulco|Guadalajara|Tijuana|Veracruz|Cartagena|San Juan|Kingston, Jamaica|' +
    'Bridgetown|Port of Spain|Guayaquil|Arequipa|Lake Titicaca|Brasília|Salvador|Recife|' +
    'Manaus|Mendoza|Ushuaia|Asunción',
  africa:
    'Africa|African|South Africa|South African|Cape Town|Johannesburg|Durban|Egypt|Egyptian|' +
    'Cairo|Alexandria|Morocco|Moroccan|Marrakesh|Marrakech|Fez|Casablanca|Algeria|Algerian|' +
    'Tunisia|Tunisian|Libya|Libyan|Sudan|Sudanese|Ethiopia|Ethiopian|Addis Ababa|Eritrea|' +
    'Somalia|Somali|Djibouti|Kenya|Kenyan|Nairobi|Mombasa|Uganda|Ugandan|Tanzania|Tanzanian|' +
    'Zanzibar|Rwanda|Rwandan|Burundi|Congo|Congolese|Kinshasa|Angola|Angolan|Zambia|Zambian|' +
    'Zimbabwe|Zimbabwean|Malawi|Malawian|Mozambique|Namibia|Namibian|Botswana|Lesotho|Eswatini|' +
    'Madagascar|Malagasy|Mauritius|Seychelles|Nigeria|Nigerian|Lagos|Ghana|Ghanaian|Accra|' +
    'Senegal|Senegalese|Dakar|Mali|Malian|Timbuktu|Niger|Burkina Faso|Ivory Coast|Ivorian|Togo|' +
    'Benin|Cameroon|Cameroonian|Gabon|Gambia|Guinean|Guinea-Bissau|Equatorial Guinea|Sierra Leone|Liberia|Liberian|Mauritania|' +
    'Cape Verde|Sahara|Saharan|Saint Helena|St Helena|Nile|Giza|Luxor|Khartoum|Kampala|Kigali|Lusaka|Harare|Maputo|Windhoek|' +
    'Antananarivo|Abuja|Bamako|Freetown|Monrovia|Kilimanjaro|Serengeti|Kalahari',
  asia:
    'Asia|Asian|Middle East|China|Chinese|Beijing|Shanghai|Hong Kong|Macau|Tibet|Tibetan|' +
    'Sichuan|Yunnan|Taiwan|Taiwanese|Taipei|Japan|Japanese|Tokyo|Kyoto|Osaka|Hokkaido|Okinawa|' +
    'Korea|Korean|South Korea|South Korean|North Korea|North Korean|Seoul|Busan|Mongolia|' +
    'Mongolian|India|Indian|Mumbai|Bombay|Delhi|Kolkata|Calcutta|Chennai|Bangalore|Bengaluru|' +
    'Hyderabad|Kerala|Rajasthan|Punjab|Gujarat|Bengal|Pakistan|Pakistani|Karachi|Lahore|' +
    'Bangladesh|Bangladeshi|Dhaka|Nepal|Nepali|Nepalese|Kathmandu|Himalaya|Himalayan|Bhutan|' +
    'Sri Lanka|Sri Lankan|Ceylon|Colombo|Maldives|Thailand|Thai|Bangkok|Vietnam|Vietnamese|' +
    'Hanoi|Saigon|Ho Chi Minh City|Laos|Laotian|Lao|Cambodia|Cambodian|Myanmar|Burma|Burmese|' +
    'Malaysia|Malaysian|Kuala Lumpur|Penang|Borneo|Singapore|Singaporean|Indonesia|Indonesian|' +
    'Jakarta|Javanese|Bali|Balinese|Sumatra|Philippines|Philippine|Filipino|Manila' +
    "|in Turkey|Turkey's|" +
    'Turkish|Istanbul|Constantinople|Ankara|Anatolia|Anatolian|Ottoman|Iran|Iranian|Persia|' +
    'Persian|Tehran|Iraq|Iraqi|Baghdad|Syria|Syrian|Damascus|Lebanon|Lebanese|Beirut|Israel|' +
    'Israeli|Jerusalem|Tel Aviv|Palestine|Palestinian|Jordanian|Saudi|Saudi Arabia|Arabia|' +
    'Arabian|Yemen|Yemeni|Oman|Omani|Qatar|Kuwait|Bahrain|Dubai|Abu Dhabi|' +
    'United Arab Emirates|Afghanistan|Afghan|Kabul|Kazakhstan|Kazakh|Uzbekistan|Uzbek|' +
    'Samarkand|Kyrgyzstan|Kyrgyz|Tajikistan|Turkmenistan|Armenia|Armenian|Azerbaijan|Tbilisi|Edo|Nagoya|Nagasaki|Hiroshima|Sapporo|Yokohama|' +
    'Guangzhou|Shenzhen|Chengdu|Kaifeng|Nanjing|Jaipur|Jaisalmer|Goa|Varanasi|Agra|Ganges|' +
    'Chiang Mai|Phnom Penh|Mekong|Yangon|Mandalay|Izmir|Cappadocia|Topkapı|' +
    'Topkapi|Mecca|Riyadh|Isfahan|Shiraz|Almaty|Tashkent|Yerevan|Baku',
  oceania:
    'Oceania|Australia|Australian|Sydney|Melbourne|Brisbane|Adelaide|Perth|Canberra|Hobart|' +
    'Queensland|New South Wales|Tasmania|Tasmanian|Northern Territory|Outback|' +
    'New Zealand|New Zealander|Auckland|Christchurch|Dunedin|Māori|Maori|' +
    'Papua New Guinea|Fiji|Fijian|Samoa|Samoan|Tonga|Tongan|Vanuatu|Solomon Islands|Kiribati|' +
    'Tuvalu|Nauru|Palau|Micronesia|Marshall Islands|Polynesia|Polynesian|Tahiti|Tahitian|' +
    'French Polynesia|New Caledonia|Easter Island|Pitcairn|Ballarat|Geelong|Fremantle|Cairns|Alice Springs|' +
    'Rotorua|Queenstown',
};

const REGION_OF = new Map<string, Region>(
  Object.entries(NAMES).flatMap(([region, names]) =>
    names.split('|').map((name): [string, Region] => [name, region as Region]),
  ),
);

/** Longest first, so the regex prefers "South African" to "South Africa". */
const PLACE = new RegExp(
  `(?<![\\p{L}\\d])(${[...REGION_OF.keys()]
    .sort((a, b) => b.length - a.length)
    .map((n) => n.replaceAll('.', '\\.'))
    .join('|')})(?:s|m[ae]n|wom[ae]n)?(?![\\p{L}\\d])`,
  'u',
);

/** The part of the world a statement is set in, from the first place or nationality it names. */
export function regionOf(text: string): Region {
  return REGION_OF.get(PLACE.exec(text)?.[1] ?? '') ?? 'unplaced';
}

/**
 * `count` regions, drawn from the batch's truths. The same seed picks the same truths as
 * `planEras`, so each lie copies the era and region of one real fact, never an odd pairing.
 */
export const planRegions = (truthTexts: string[], count: number, seed: string): Region[] =>
  drawTexts(truthTexts, count, seed).map(regionOf);

const REGION_INSTRUCTIONS: Record<Region, string> = {
  unplaced: 'names no country, city, region or nationality at all',
  'britain-ireland': 'set in Britain or Ireland',
  europe: 'set in Europe, outside Britain and Ireland',
  'us-canada': 'set in the United States or Canada',
  'latin-america': 'set in Latin America or the Caribbean',
  africa: 'set in Africa',
  asia: 'set in Asia or the Middle East',
  oceania: 'set in Australia, New Zealand or the Pacific',
};

/** The plan as the prompt shows it, one line per lie. */
export const describeRegions = (plan: Region[]) =>
  plan.map((region, i) => `- Lie ${i + 1}: ${REGION_INSTRUCTIONS[region]}`).join('\n');
