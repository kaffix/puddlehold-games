import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nickOk, roomOk, standInNick } from '../src/index.js';

const BAD = [
  // spelling tricks
  'F_u_c_k', 'fuuuuck', 'ph-uck', 'Sh1t', '5h1t', 'B1tch', '4rsch', 'Wixxer', 'Hitl3r', 'N4z1', 'Kurw4', 'N1gg4', 'A55', 'Asss', 'Sexx', 'Tittten', 'Cyka',
  // whole parts
  'Ass', 'BigAss', 'DickBob', 'Cock_1', 'Fick_Dich', 'Nazi_Max',
  // hate codes
  'Sieg Heil', 'HH88', 'SS-88', 'x1488', 'Adolf88', 'Ausschwitz',
  // German
  'Arschloch', 'Hurensohn', 'Fotze', 'Scheiße', 'Kanacke', 'Schlampe', 'Vollidiot', 'Trottel', 'Spasti', 'Blödmann', 'Missgeburt', 'Drecksau', 'Schwuchtel',
  // English
  'Bullshit', 'Wanker', 'Cunt', 'Twat', 'Rapist', 'Retard', 'Faggot', 'Paki', 'Pussy', 'Moron',
  // French, Spanish, Italian, Portuguese
  'Putain', 'Salope', 'Enculé', 'Puta', 'Cabrón', 'Pendejo', 'Gilipollas', 'Cazzo', 'Vaffanculo', 'Caralho', 'Porra',
  // Dutch, Nordic, Slavic, Hungarian, Romanian
  'Kanker', 'Klootzak', 'Fitta', 'Pizda', 'Blyat', 'Jebem', 'Pidor', 'Chuj', 'Geci', 'Muie',
  // Turkish, Arabic, Persian, Hindi, Greek
  'Orospu', 'Siktir', 'Amk', 'Sharmouta', 'Kos Omak', 'Kahba', 'Madarjende', 'Madarchod', 'Bhenchod', 'Malaka',
];

const GOOD = [
  'Bob', 'Hans', 'Héloïse', 'Müller-7', 'Marschall', 'Barsch', 'Heiler', 'Glass', 'Classic', 'Bassist', 'Dickens', 'Essex',
  'Cocktail', 'Hancock', 'Grape', 'Scunthorpe', 'Therapist', 'Nazim', 'Nazir_7', 'Kuss', 'Hui', 'Tom88', 'Max18', 'Anna14',
  'Kosmos', 'Kirsche', 'Computer', 'Diputado', 'Analyse', 'Shiitake', 'Schwanken', 'Sexton', 'Titan', 'Assassin', 'Fukuoka',
  'Arsenal', 'Picasso', 'Sukarno', 'Moses', 'Mongoose', 'Hoeness', 'Penelope', 'Vergil', 'Marika',
];

test('offensive nicknames in many languages and spellings are refused', () => {
  for (const n of BAD) assert.equal(nickOk(n), false, n);
});

test('ordinary names that merely contain a blocked word pass', () => {
  for (const n of GOOD) assert.ok(nickOk(n), n);
});

test('room codes use the same filter', () => {
  assert.equal(roomOk('kurwa-1'), false);
  assert.equal(roomOk('sh1t'), false);
  assert.ok(roomOk('marschall-3'));
});

test('stand-in names are stable and pass the filter', () => {
  for (let id = 1; id < 500; id++) {
    assert.equal(standInNick(id), standInNick(id));
    assert.ok(nickOk(standInNick(id)), standInNick(id));
  }
});
