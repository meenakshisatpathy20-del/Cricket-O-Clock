// Real countries, invented players. The match is simulated, so no real person gets a made-up score.
export interface Team { code: string; name: string; flag: string; accent: string; stripes: [string, string, string]; squad: string[] }

const team = (code: string, name: string, flag: string, accent: string, stripes: [string, string, string], squad: string): Team =>
  ({ code, name, flag, accent, stripes, squad: squad.split(', ') });

export const TEAMS: Record<string, Team> = {
  IND: team('IND', 'India', 'in', '#ff9933', ['#ff9933', '#ffffff', '#138808'],
    'Ishaan Raot, Dev Malhani, Kabir Sethia, Arjun Pillath, Neel Kaporia, Samar Joshan, Vivaan Nairo, Yash Gillani, Omkar Bhattar, Tejas Rawalkar, Zubin Dastoor'),
  AUS: team('AUS', 'Australia', 'au', '#4f74f0', ['#00008b', '#ffffff', '#e4002b'],
    'Lachie Boydon, Tom Hartigan, Jai Walkerby, Cooper Dace, Flynn Marlowe, Hugo Trask, Angus Pellew, Beau Rickard, Kai Sunder, Reid Colton, Dane Orrick'),
  ENG: team('ENG', 'England', 'gb-eng', '#f4f4f5', ['#ffffff', '#ce1124', '#ffffff'],
    'Harry Nashe, Will Priorley, Owen Marshe, Jack Lyleton, Sam Crofter, Ben Tullis, Alfie Reidman, Joe Halewood, Max Thornby, Toby Fenn, Luke Ashdene'),
  RSA: team('RSA', 'South Africa', 'za', '#00a86b', ['#007749', '#ffb81c', '#e03c31'],
    'Thabo Nkosana, Ruan Bothma, Sipho Dubeni, Pieter Vlokman, Lwazi Mbeko, Dirk Steynberg, Anele Zunga, Jaco Louwen, Themba Radile, Craig Hendrik, Neo Molapi'),
  BAN: team('BAN', 'Bangladesh', 'bd', '#12a06f', ['#006a4e', '#f42a41', '#006a4e'],
    'Tareq Hasnat, Imran Kabiri, Nayeem Ishtiaq, Rafi Ahmedin, Sohan Miahr, Zahid Alamgir, Fahim Noorul, Rubel Khandker, Arif Chowdhan, Shuvo Barman, Tanvir Sikdar'),
  SRI: team('SRI', 'Sri Lanka', 'lk', '#ffb700', ['#ffb700', '#8d153a', '#00534e'],
    'Kasun Pereran, Nuwan Silvari, Dilan Jayaweer, Sahan Rathnake, Ravindu Gamagen, Chamod Fonsel, Isuru Bandaral, Tharindu Kosal, Lahiru Weeram, Pasan Mendith, Janith Samaraj'),
  NZL: team('NZL', 'New Zealand', 'nz', '#8fa3bf', ['#00247d', '#ffffff', '#cc142b'],
    'Finn Calloway, Josh Tamati, Ryan Holloway, Matiu Parata, Ethan Birkett, Luca Shand, Caleb Rewiti, Nate Osborne, Hemi Walden, Scott Averill, Drew Kingi'),
  PAK: team('PAK', 'Pakistan', 'pk', '#2fae5e', ['#01411c', '#ffffff', '#01411c'],
    'Bilal Qureshan, Hamza Tariqi, Usman Ghazni, Faisal Mirzad, Adeel Khokhar, Saad Bukharin, Junaid Lodhir, Waqas Niazal, Talha Sherwan, Omar Gulzari, Rehan Butter'),
};

export const FIXTURES: [string, string][] = [['AUS', 'IND'], ['RSA', 'ENG'], ['SRI', 'BAN'], ['NZL', 'PAK']];
