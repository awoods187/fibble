/**
 * The names `regionOf` knows (ADR 0018). Matching is case-sensitive and prefers longer names, so
 * "New Mexico" beats "Mexico". To add a name, ask first whether it's often something else: if it
 * is, it belongs in AMBIGUOUS.
 */

export const NAMED_REGIONS = [
  'britain-ireland',
  'europe',
  'us-canada',
  'latin-america',
  'africa',
  'asia',
  'oceania',
] as const;
export type NamedRegion = (typeof NAMED_REGIONS)[number];
type Names = Record<NamedRegion, string[]>;

const list = (names: string) =>
  names
    .split(/[|\n]/)
    .map((n) => n.trim())
    .filter(Boolean);

/** Countries, states, regions and well-known cities. */
export const PLACES: Names = {
  'britain-ireland': list(`
    Britain|Great Britain|United Kingdom|UK|England|Scotland|Wales|Ireland|Northern Ireland
    London|Manchester|Liverpool|Birmingham|Leeds|Sheffield|Bristol|Oxford|Cambridge|Newcastle
    Norwich|Nottingham|Leicester|Brighton|Blackpool|Wimbledon|Wembley|York|Edinburgh|Glasgow
    Aberdeen|Dundee|Cardiff|Swansea|Belfast|Dublin|Galway|County Cork|Yorkshire|Lancashire
    Cornwall|Devon|Dorset|Somerset|Sussex|Surrey|Essex|Norfolk|Suffolk|Lincolnshire
    Nottinghamshire|Derbyshire|Cumbria|Northumberland|Gloucestershire|Wiltshire|Hampshire
    Shropshire|Cheshire|Staffordshire|Warwickshire|Shetland|Orkney|Hebrides|Isle of Man
    Channel Island|Channel Islands|Guernsey|Thames`),
  europe: list(`
    Europe|France|Paris|Lyon|Marseille|Bordeaux|Strasbourg|Toulouse|Brittany|Normandy|Germany
    Berlin|Munich|Hamburg|Frankfurt|Stuttgart|Leipzig|Dresden|Nuremberg|Heidelberg|Bavaria|Prussia
    Saxony|Austria|Vienna|Salzburg|Innsbruck|Switzerland|Zurich|Geneva|Basel|Bern|Italy|Rome|Venice
    Milan|Naples|Turin|Verona|Pisa|Bologna|Genoa|Palermo|Sicily|Sardinia|Tuscany|Spain|Madrid
    Barcelona|Seville|Granada|Valencia|Bilbao|Catalonia|Basque Country|Portugal|Lisbon|Porto
    Netherlands|Amsterdam|Rotterdam|Belgium|Brussels|Antwerp|Ghent|Bruges|Luxembourg|Denmark
    Copenhagen|Sweden|Stockholm|Gothenburg|Malmö|Uppsala|Norway|Oslo|Bergen|Trondheim|Svalbard
    Finland|Helsinki|Iceland|Reykjavik|Reykjavík|Greenland|Faroe Islands|Poland|Warsaw|Krakow|Kraków
    Gdańsk|Gdansk|Czech Republic|Czechia|Czechoslovakia|Prague|Bohemia|Slovakia|Bratislava|Slovenia
    Ljubljana|Hungary|Budapest|Romania|Bucharest|Transylvania|Bulgaria|Greece|Athens|Crete
    Thessaloniki|Croatia|Zagreb|Dubrovnik|Serbia|Belgrade|Bosnia|Albania|Macedonia|Montenegro|Kosovo
    Yugoslavia|Malta|Cyprus|Estonia|Tallinn|Latvia|Riga|Lithuania|Vilnius|Belarus|Minsk|Ukraine|Kyiv
    Odesa|Moldova|Russia|Soviet Union|USSR|Moscow|St Petersburg|St. Petersburg|Saint Petersburg
    Novgorod|Kazan|Siberia|Lake Baikal|Vladivostok|Monaco|Andorra|Liechtenstein|San Marino|Vatican
    Scandinavia|Alps`),
  'us-canada': list(`
    United States|US|U.S.|USA|America|North America|New York|Los Angeles|Chicago|Boston|Philadelphia
    San Francisco|San Diego|San Antonio|San Jose|Sacramento|Seattle|Tacoma|Spokane|Portland|Detroit
    Houston|Dallas|Atlanta|Miami|Tampa|New Orleans|Las Vegas|Denver|Baltimore|Cleveland|Cincinnati
    Pittsburgh|Milwaukee|Minneapolis|St. Louis|St Louis|Nashville|Memphis|Indianapolis|Kansas City
    Salt Lake City|Santa Fe|Albuquerque|Tucson|Anchorage|Honolulu|Hollywood|Broadway|Brooklyn|Bronx
    Manhattan|Long Island|Harvard|Yale|Princeton|New England|Midwest|Mojave|Rocky Mountains|Alabama
    Alaska|Arizona|Arkansas|California|Colorado|Connecticut|Delaware|Florida|Hawaii|Idaho|Illinois
    Indiana|Iowa|Kansas|Kentucky|Louisiana|Maine|Maryland|Massachusetts|Michigan|Minnesota
    Mississippi|Missouri|Montana|Nebraska|Nevada|New Hampshire|New Jersey|New Mexico|North Carolina
    South Carolina|North Dakota|South Dakota|Ohio|Oklahoma|Oregon|Pennsylvania|Rhode Island
    Tennessee|Texas|Utah|Vermont|West Virginia|Washington|Wisconsin|Wyoming|Canada|Toronto|Montreal
    Vancouver|Ottawa|Calgary|Edmonton|Winnipeg|Halifax|Quebec|Québec|Ontario|Manitoba|Saskatchewan
    Alberta|British Columbia|Nova Scotia|New Brunswick|Newfoundland|Yukon|Nunavut|NFL|NBA|NHL|MLB`),
  'latin-america': list(`
    Latin America|South America|Central America|Caribbean|West Indies|Mexico|Mexico City|Oaxaca
    Yucatán|Yucatan|Acapulco|Guadalajara|Tijuana|Veracruz|Guatemala|Belize|Honduras|El Salvador
    Nicaragua|Costa Rica|Panama|Cuba|Havana|Jamaica|Haiti|Dominican Republic|Puerto Rico|San Juan
    Trinidad|Port of Spain|Barbados|Bridgetown|Bahamas|Bermuda|Colombia|Bogotá|Bogota|Medellín
    Cartagena|Venezuela|Caracas|Ecuador|Quito|Guayaquil|Galápagos|Galapagos|Peru|Cusco|Arequipa
    Lake Titicaca|Bolivia|La Paz|Brazil|Rio de Janeiro|São Paulo|Sao Paulo|Brasília|Bahia|Recife
    Manaus|Amazon River|Amazon rainforest|Paraguay|Asunción|Uruguay|Montevideo|Argentina
    Buenos Aires|Mendoza|Ushuaia|Patagonia|Chile|Valparaíso|Valparaiso|Guyana|Suriname|French Guiana
    Andes|Falkland Islands`),
  africa: list(`
    Africa|South Africa|Cape Town|Johannesburg|Durban|Egypt|Cairo|Alexandria|Giza|Luxor|Nile|Morocco
    Marrakesh|Marrakech|Fez|Casablanca|Algeria|Tunisia|Libya|Sudan|South Sudan|Khartoum|Ethiopia
    Addis Ababa|Eritrea|Somalia|Djibouti|Kenya|Nairobi|Mombasa|Uganda|Kampala|Tanzania|Zanzibar
    Kilimanjaro|Serengeti|Rwanda|Kigali|Burundi|Congo|Kinshasa|Angola|Zambia|Lusaka|Zimbabwe|Harare
    Malawi|Mozambique|Maputo|Namibia|Windhoek|Botswana|Kalahari|Lesotho|Eswatini|Madagascar
    Antananarivo|Mauritius|Seychelles|Nigeria|Lagos|Abuja|Ghana|Accra|Senegal|Dakar|Mali|Bamako
    Timbuktu|Niger|Burkina Faso|Ivory Coast|Togo|Benin|Cameroon|Gabon|Gambia|Guinea-Bissau
    Equatorial Guinea|Sierra Leone|Freetown|Liberia|Monrovia|Mauritania|Cape Verde|Sahara
    Saint Helena|St Helena`),
  asia: list(`
    Asia|Middle East|China|Beijing|Shanghai|Guangzhou|Shenzhen|Chengdu|Nanjing|Kaifeng|Hong Kong
    Macau|Tibet|Sichuan|Yunnan|Taiwan|Taipei|Japan|Tokyo|Edo|Kyoto|Osaka|Nagoya|Nagasaki|Hiroshima
    Sapporo|Yokohama|Hokkaido|Okinawa|Korea|South Korea|North Korea|Seoul|Busan|Pyongyang|Mongolia
    India|Mumbai|Bombay|Delhi|Kolkata|Calcutta|Chennai|Bangalore|Bengaluru|Hyderabad|Jaipur
    Jaisalmer|Goa|Varanasi|Agra|Ganges|Kerala|Rajasthan|Punjab|Gujarat|Bengal|Pakistan|Karachi
    Lahore|Bangladesh|Dhaka|Nepal|Kathmandu|Himalaya|Himalayas|Bhutan|Sri Lanka|Ceylon|Colombo
    Maldives|Thailand|Bangkok|Chiang Mai|Vietnam|Hanoi|Saigon|Ho Chi Minh City|Mekong|Laos|Cambodia
    Phnom Penh|Myanmar|Burma|Yangon|Mandalay|Malaysia|Kuala Lumpur|Penang|Borneo|Singapore|Indonesia
    Jakarta|island of Java|Bali|Sumatra|Philippines|Manila|Istanbul|Constantinople|Ankara|Izmir
    Cappadocia|Anatolia|Topkapı|Topkapi|Iran|Isfahan|Shiraz|Persia|Tehran|Iraq|Baghdad|Syria|Damascus
    Lebanon|Beirut|Jerusalem|Tel Aviv|Palestine|Saudi Arabia|Mecca|Riyadh|Arabia|Yemen|Oman|Qatar
    Kuwait|Bahrain|Dubai|Abu Dhabi|United Arab Emirates|Afghanistan|Kabul|Kazakhstan|Almaty
    Uzbekistan|Samarkand|Tashkent|Kyrgyzstan|Tajikistan|Turkmenistan|Armenia|Yerevan|Azerbaijan|Baku
    Tbilisi`),
  oceania: list(`
    Oceania|Australia|Melbourne|Brisbane|Adelaide|Perth|Canberra|Hobart|Geelong|Fremantle|Ballarat
    Cairns|Alice Springs|Queensland|New South Wales|Tasmania|Northern Territory|Outback|New Zealand
    Auckland|Christchurch|Dunedin|Queenstown|Rotorua|New Guinea|Papua New Guinea|Fiji|Samoa|Tonga
    Vanuatu|Solomon Islands|Kiribati|Tuvalu|Nauru|Palau|Micronesia|Marshall Islands|Polynesia|Tahiti
    French Polynesia|New Caledonia|Easter Island|Pitcairn`),
};

/** Nationalities and peoples. "-s", "-man" and "-woman" endings are matched too. */
export const PEOPLES: Names = {
  'britain-ireland': list(`
    British|Briton|English|Scottish|Scots|Scot|Welsh|Irish|Cornish|Hebridean|Manx|Londoner`),
  europe: list(`
    European|French|Parisian|German|Bavarian|Prussian|Austrian|Viennese|Swiss|Italian|Roman|Venetian
    Sicilian|Spanish|Spaniard|Catalan|Basque|Portuguese|Dutch|Belgian|Danish|Dane|Swedish|Swede
    Norwegian|Finnish|Finn|Icelandic|Icelander|Polish|Czech|Czechoslovak|Slovak|Slovenian|Hungarian
    Romanian|Bulgarian|Greek|Athenian|Croatian|Croat|Serbian|Serb|Bosnian|Albanian|Macedonian
    Montenegrin|Maltese|Cypriot|Estonian|Latvian|Lithuanian|Belarusian|Ukrainian|Moldovan|Russian
    Soviet|Siberian|Scandinavian|Alpine`),
  'us-canada': list(`
    American|North American|Native American|New Yorker|Texan|Californian|Alaskan|Hawaiian|Appalachian
    Canadian`),
  'latin-america': list(`
    Latin American|South American|Central American|West Indian|Mexican|Aztec|Mayan|Guatemalan
    Belizean|Honduran|Salvadoran|Nicaraguan|Costa Rican|Panamanian|Cuban|Jamaican|Haitian
    Puerto Rican|Trinidadian|Barbadian|Bahamian|Bermudian|Colombian|Venezuelan|Ecuadorian|Peruvian
    Inca|Bolivian|Brazilian|Amazonian|Paraguayan|Uruguayan|Argentine|Argentinian|Patagonian|Chilean
    Guyanese|Surinamese|Andean`),
  africa: list(`
    African|South African|Egyptian|Moroccan|Algerian|Tunisian|Libyan|Sudanese|Ethiopian|Eritrean
    Somali|Kenyan|Ugandan|Tanzanian|Rwandan|Burundian|Congolese|Angolan|Zambian|Zimbabwean|Malawian
    Mozambican|Namibian|Malagasy|Mauritian|Nigerian|Nigerien|Ghanaian|Senegalese|Malian|Ivorian
    Togolese|Beninese|Cameroonian|Gabonese|Gambian|Guinean|Chadian|Liberian|Saharan`),
  asia: list(`
    Asian|Chinese|Tibetan|Taiwanese|Japanese|Korean|South Korean|North Korean|Mongolian|Indian
    Bengali|Pakistani|Bangladeshi|Nepali|Nepalese|Himalayan|Bhutanese|Sri Lankan|Maldivian|Thai
    Vietnamese|Laotian|Lao|Cambodian|Burmese|Malaysian|Singaporean|Indonesian|Javanese|Balinese
    Philippine|Filipino|Turkish|Turk|Anatolian|Ottoman|Iranian|Persian|Iraqi|Syrian|Lebanese|Israeli
    Palestinian|Jordanian|Saudi|Saudi Arabian|Arabian|Yemeni|Omani|Qatari|Kuwaiti|Bahraini|Emirati
    Afghan|Kazakh|Uzbek|Kyrgyz|Tajik|Turkmen|Armenian|Azerbaijani`),
  oceania: list(`
    Australian|Tasmanian|New Zealander|Māori|Maori|Papuan|Fijian|Samoan|Tongan|Polynesian|Tahitian`),
};

/**
 * Places whose name is often a person, an animal or a thing. They count only where the wording
 * makes them a place: "in Turkey", "southern Chad", "Jordan's capital", "Athens, Georgia".
 * Georgia is read as the US state, the likelier one here; Tbilisi is in PLACES.
 */
export const AMBIGUOUS: Names = {
  'britain-ireland': list('Bath|Cork|Kent|Reading|Lincoln|Derby'),
  europe: list('Florence|Cologne|Nice|Sofia'),
  'us-canada': list('Georgia|Virginia|Austin|Phoenix|Orlando|Buffalo|Columbus|Savannah'),
  'latin-america': list('Lima|Salvador|Santiago|Maya'),
  africa: list('Chad|Guinea'),
  asia: list('Turkey|Jordan|Israel'),
  oceania: list('Sydney|Darwin|Wellington|Victoria'),
};

/** Phrases that contain a name above but don't place anything. */
export const NOT_PLACES: RegExp[] = [
  /US\$/u,
  /(?:Duke|Duchess|Earl|Countess|Marquess|Marquis|Baron|Baroness|Viscount|Prince|Princess) of \p{Lu}\p{L}+/u,
  /Jack London/u,
  /Irving Berlin/u,
  /John Denver/u,
  /Paris Hilton/u,
  /Indiana Jones/u,
  /Hannah Montana/u,
  /Tennessee Williams/u,
  /Huckleberry Finn/u,
  /Washington Irving/u,
  /(?:George|Martha|Denzel|Dinah|Booker T\.) Washington/u,
  /Mechanical Turk/u,
  /Great Danes?/u,
  /French (?:fr(?:y|ies)|toast|horns?|press|bulldogs?|kiss|doors?|windows?|braids?)/u,
  /Brussels sprouts?/u,
  /Swiss (?:cheese|army knife|army knives|roll)/u,
  /Danish pastr(?:y|ies)/u,
  /Greek (?:yoghurt|yogurt|salad)/u,
  /English (?:breakfast|muffins?|horns?|bulldogs?)/u,
  /Irish (?:stew|coffee|setters?|wolfhounds?)/u,
  /German (?:shepherds?|measles)/u,
  /Dutch (?:ovens?|courage)/u,
  /Russian (?:roulette|dolls?)/u,
  /Siberian husk(?:y|ies)/u,
  /Turkish (?:delight|baths?)/u,
  /Persian (?:cats?|rugs?|carpets?)/u,
  /Chinese (?:checkers|whispers)/u,
  /Indian (?:ink|summer)/u,
  /Panama hats?/u,
  /Bermuda (?:shorts|grass)/u,
  /Boston (?:terriers?|cream)/u,
  /Hawaiian (?:pizzas?|shirts?)/u,
  /Canada (?:goose|geese)/u,
];
