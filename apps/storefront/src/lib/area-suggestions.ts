/**
 * Common areas to suggest as the shopper types, by country and then region (by its name, as
 * the region select submits it). Suggestions only: any area can be typed.
 */
// prettier-ignore
export const AREA_SUGGESTIONS: Record<string, Record<string, string[]>> = {
  AE: {
    Dubai: ["Al Barsha","Al Furjan","Al Garhoud","Al Jaddaf","Al Karama","Al Mankhool","Al Mizhar","Al Nahda","Al Quoz","Al Qusais","Al Rashidiya","Al Safa","Al Satwa","Al Warqa","Al Wasl","Arabian Ranches","Bur Dubai","Business Bay","DAMAC Hills","Deira","DIFC","Discovery Gardens","Downtown Dubai","Dubai Creek Harbour","Dubai Hills Estate","Dubai Investments Park","Dubai Marina","Dubai Silicon Oasis","Dubai Sports City","Emirates Hills","International City","Jebel Ali","Jumeirah","Jumeirah Beach Residence (JBR)","Jumeirah Lake Towers (JLT)","Jumeirah Village Circle (JVC)","Jumeirah Village Triangle (JVT)","Mirdif","Motor City","Mudon","Nad Al Sheba","Oud Metha","Palm Jumeirah","The Greens","The Meadows","The Springs","Town Square","Umm Suqeim"],
    "Abu Dhabi": ["Al Bateen","Al Khalidiyah","Al Maryah Island","Al Mushrif","Al Nahyan","Al Raha Beach","Al Reef","Al Reem Island","Al Shamkha","Al Ain","Baniyas","Corniche","Khalifa City","Masdar City","Mohammed Bin Zayed City","Musaffah","Saadiyat Island","Tourist Club Area","Yas Island"],
    Sharjah: ["Al Khan","Al Majaz","Al Nabba","Al Nahda","Al Qasimia","Al Taawun","Al Yarmook","Al Zahia","Aljada","Muwaileh","Rolla","University City"],
    Ajman: ["Ajman Corniche","Al Jurf","Al Mowaihat","Al Nuaimiya","Al Rashidiya","Al Rawda","Al Zorah","Emirates City"],
    "Umm Al Quwain": ["Al Raas","Al Ramlah","Al Salamah","Umm Al Quwain Marina"],
    "Ras Al Khaimah": ["Al Dhait","Al Hamra Village","Al Marjan Island","Al Nakheel","Khuzam","Mina Al Arab"],
    Fujairah: ["Al Faseel","Dibba","Fujairah City","Merashid"],
  },
};
