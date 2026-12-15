#!/usr/bin/env python3
# Card scenes for the expansion "Die drei Reiche". Uses the scene renderer from tools/cardart.py and adds
# two backgrounds (Sultanat: desert with palace and palms, Shogunat: rice terraces with pagoda and torii)
# plus a SPEC entry per card. Figures come from tools/reiche_sprites.py (assets/art/dom_*.png).
#   python3 tools/reiche_sprites.py && python3 tools/cardart_reiche.py [--siege ../siege] [--preview sheet.png]
import argparse, json, math, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import cardart as ca
from PIL import Image

ca.THEMES['S'] = dict(sky=[(236, 150, 80), (244, 178, 96), (250, 204, 120), (252, 224, 150), (254, 238, 190)], sun=(255, 250, 220),
                      hills=[(226, 186, 120), (208, 164, 98)], ground='tex_sand',
                      props=[('dom_palast', 70, 112, .18), ('dom_palme', 300, 120, .08), ('dom_palme', 346, 92, .2), ('dom_palme', 14, 80, .25)])
ca.THEMES['N'] = dict(sky=[(150, 180, 220), (186, 198, 228), (222, 206, 222), (244, 212, 210), (252, 228, 206)], sun=(250, 120, 100),
                      hills=[(120, 168, 104), (92, 146, 82)], ground='tex_lush',
                      props=[('dom_pagode', 300, 132, .15), ('dom_torii', 60, 78, .12), ('pine', 352, 96, .25), ('bush', 120, 30, .1)])

# realm -> theme; Königreich keeps the color scenes of the base game
REALM_THEME = {'S': 'S', 'N': 'N'}

SPEC = {
    # white
    'd_w_knappe': dict(fig=[('dom_knappe', 180, 118)], fx=[('fx_holyAura_2', 196, 150, 140, True)]),
    'd_w_priesterin': dict(fig=[('dom_priesterin', 180, 168)]),
    'd_w_samurai': dict(fig=[('dom_samurai', 180, 160)]),
    'd_w_ordensritter': dict(fig=[('dom_ordensritter', 130, 150), ('dom_ordensritter', 250, 120)]),
    'd_w_konzil': dict(fig=[('monk_idle', 80, 104), ('papst_idle', 180, 150), ('monk_idle', 280, 104, True), ('relic_wurstbrot', 180, 34)], fx=[('fx_revelation_2', 180, 70, 240)]),
    'd_w_kodex': dict(fig=[('dom_samurai', 140, 150), ('raubritter_hit1', 270, 120, True)], fx=[('fx_divineShield_2', 140, 140, 180)]),
    'd_w_sultanin': dict(fig=[('dom_sultanin', 180, 168)], fx=[('fx_holyAura_2', 180, 200, 220, True)]),
    'd_w_heilig': dict(fig=[('papst_cast4', 110, 160), ('cavetroll_hit1', 268, 140, True)], fx=[('fx_banish_2', 268, 180, 200)]),
    # blue
    'd_t_gutachter': dict(fig=[('dom_gutachter', 150, 140), ('item_tomeInt', 270, 56)], fx=[('fx_tome_2', 260, 110, 130)]),
    'd_t_sterndeuter': dict(fig=[('dom_sterndeuter', 160, 160)], fx=[('fx_visionPct_2', 270, 70, 130)]),
    'd_t_antrag': dict(fig=[('vill4', 100, 96), ('proj_scroll_1', 170, 40), ('proj_scroll_1', 210, 40), ('johann_idle', 280, 150, True)], fx=[('fx_loadingStop_2', 200, 80, 120)]),
    'd_t_fata': dict(fig=[('raubritter_hit2', 180, 120)], fx=[('fx_teleport_2', 180, 170, 260)]),
    'd_t_dschinn': dict(fig=[('dom_dschinn', 170, 170), ('dom_lampe', 260, 46)], fx=[('fx_tele_buff_2', 200, 200, 160, True)]),
    'd_t_wesir': dict(fig=[('dom_wesir', 170, 168)], fx=[('fx_greedAura_2', 170, 150, 200, True)]),
    'd_t_reform': dict(fig=[('dom_wesir', 110, 150), ('peasant_hit1', 240, 90, True), ('monk_hit1', 300, 90, True)], fx=[('fx_civilService_2', 260, 110, 200)]),
    # black
    'd_j_ninja': dict(fig=[('dom_ninja', 180, 150)], fx=[('fx_smugMockery_2', 270, 80, 100)]),
    'd_j_glied': dict(fig=[('dom_glied', 180, 150)]),
    'd_j_kappa': dict(fig=[('dom_kappa', 180, 130), ('item_slipper', 270, 30)]),
    'd_j_fugu': dict(fig=[('dom_koi', 240, 60), ('landsknecht_hit2', 120, 130)], fx=[('fx_tele_poison_2', 240, 150, 160)]),
    'd_j_yurei': dict(fig=[('well', 270, 100), ('dom_yurei', 160, 160)], fx=[('fx_corrosiveFog_2', 180, 200, 320, True)]),
    'd_j_niesen': dict(fig=[('peasant_hit1', 100, 110), ('rat_idle', 200, 40), ('monk_hit2', 280, 100, True)], fx=[('fx_corrosiveFog_2', 180, 140, 320)]),
    'd_j_shogun': dict(fig=[('dom_shogun', 180, 176)], fx=[('fx_tele_danger_2', 180, 220, 240, True)]),
    'd_j_testament': dict(fig=[('raubritter_idle', 120, 150), ('chest', 250, 60), ('coins', 300, 30)], fx=[('fx_greedAura_2', 120, 140, 200)]),
    # red
    'd_b_feuerschlucker': dict(fig=[('dom_feuerschlucker', 160, 150)], fx=[('fx_holyFlame_2', 270, 100, 150)]),
    'd_b_gewuerz': dict(fig=[('dom_gewuerz', 160, 160), ('sacks', 290, 50)], fx=[('fx_bagThrow_2', 270, 90, 110)]),
    'd_b_feuerwerk': dict(fig=[('dom_feuerschlucker', 100, 120)], fx=[('fx_meteorHit_2', 250, 80, 180), ('fx_fertilizerBlast_2', 300, 150, 120)]),
    'd_b_bierkrieg': dict(fig=[('peasant_attack3', 90, 120), ('relic_kronkorken', 180, 36), ('landsknecht_attack3', 280, 120, True)], fx=[('fx_bannerCharge_2', 180, 120, 280)]),
    'd_b_kamel': dict(fig=[('dom_kamel', 180, 196)]),
    'd_b_brand': dict(fig=[('house_b', 240, 130), ('peasant_attack3', 100, 120)], fx=[('fx_holyFlame_2', 240, 120, 200)]),
    'd_b_sultan': dict(fig=[('dom_sultan', 180, 168)], fx=[('fx_roar_2', 280, 80, 110)]),
    'd_b_zorn': dict(fig=[('dom_sultan', 100, 150), ('raubritter_hit1', 250, 110, True), ('peasant_hit1', 310, 90, True)], fx=[('fx_blazingFaith_2', 270, 120, 220)]),
    # green
    'd_m_koi': dict(fig=[('dom_koi', 180, 90)], fx=[('fx_chamomileAura_2', 180, 200, 260, True)]),
    'd_m_pilz': dict(fig=[('dom_pilz', 150, 150), ('dom_frosch', 260, 44), ('dom_frosch', 310, 38, True)]),
    'd_m_tanuki': dict(fig=[('dom_tanuki', 180, 110)]),
    'd_m_frosch': dict(fig=[('peasant_hit1', 110, 100), ('pfuetze_M', 220, 50), ('dom_frosch', 250, 46), ('dom_frosch', 310, 40, True)], fx=[('fx_teleport_2', 120, 170, 140)]),
    'd_m_kirsch': dict(fig=[('robin_idle', 170, 150)], fx=[('fx_chamomileAura_2', 180, 110, 320)]),
    'd_m_bambus': dict(fig=[('dom_bambus', 180, 178)]),
    'd_m_kami': dict(fig=[('dom_kami', 180, 176)], fx=[('fx_holyAura_2', 180, 210, 280, True)]),
    'd_m_pfeil': dict(fig=[('robin_attack3', 110, 150), ('wolf_hit1', 280, 80, True)], fx=[('fx_sherwoodLeap_2', 210, 100, 160)]),
    # artifacts
    'd_r_teppich': dict(fig=[('dom_teppich', 180, 80)], fx=[('fx_tele_buff_2', 180, 210, 220, True)], theme='S'),
    'd_r_katana': dict(fig=[('dom_katana', 180, 70)], fx=[('fx_holyAura_2', 180, 210, 240, True)], theme='N'),
    'd_r_lampe': dict(fig=[('dom_lampe', 180, 90)], fx=[('fx_tele_buff_2', 180, 210, 220, True)], theme='S'),
    'd_r_karte': dict(fig=[('dom_weltkarte', 180, 130)], theme='X'),
    'd_r_karakuri': dict(fig=[('dom_karakuri', 180, 140)], theme='N'),
    # tokens
    'tok_ritter': dict(fig=[('dom_ordensritter', 180, 150)]),
    'tok_frosch': dict(fig=[('dom_frosch', 180, 90)]),
    'tok_dschinn': dict(fig=[('dom_dschinn', 180, 170)], theme='S'),
}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--siege', default=os.path.join(ca.ROOT, '..', 'siege'))
    ap.add_argument('--preview')
    ap.add_argument('ids', nargs='*')
    a = ap.parse_args()
    js = f"import('{ca.ROOT}/js/cards.js').then(m=>console.log(JSON.stringify(Object.values(m.CARDS).filter(c=>c.set==='reiche').map(c=>({{id:c.id,type:c.type,color:c.color,art:c.art,realm:c.realm}})))))"
    cards = json.loads(os.popen(f'node -e "{js}"').read())
    lib = ca.Lib(a.siege, ca.ROOT)
    done = []
    for c in cards:
        if a.ids and c['id'] not in a.ids:
            continue
        spec = dict(SPEC.get(c['id'], {}))
        if 'theme' not in spec and c.get('realm') in REALM_THEME:
            spec['theme'] = REALM_THEME[c['realm']]
        ca.SPEC[c['id']] = spec
        img = ca.render(lib, c)
        img.save(os.path.join(ca.OUT, c['id'] + '.webp'), quality=86, method=6)
        done.append(img)
    if a.preview and done:
        W, H = ca.W, ca.H
        cols = 6
        sheet = Image.new('RGB', (cols * (W // 2 + 4), math.ceil(len(done) / cols) * (H // 2 + 4)), (30, 20, 10))
        for i, img in enumerate(done):
            sheet.paste(img.resize((W // 2, H // 2), Image.LANCZOS), ((i % cols) * (W // 2 + 4), (i // cols) * (H // 2 + 4)))
        sheet.save(a.preview)
    print(f'{len(done)} Szenen -> {ca.OUT}')


if __name__ == '__main__':
    main()
