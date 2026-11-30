# グミ勉 ガチャ動画「彗星」のシーンを作るスクリプト
# 使い方：Blender の「Scripting」タブ → 新規 → これを貼る → ▶（Run Script）
#   今のシーンの中身は消して作り直します（新しいファイルで実行してください）
# 確かめた版：Blender 5.3（4.2 以降なら動くように書いています）
#
# 流れ（30fps・約5秒。長さは設定の INTRO_FRAMES など）
#   はじめ：空の遠くに四芒星が、大きくなりながら2回転して小さく消える。そこから彗星が生まれる
#   COMET_DELAY 秒後：彗星が遠くからだんだん速くなりながら向かってくる
#   カメラのすぐそば（約3m）を、いちばん速く通り過ぎる
#   ゆるいカーブで地球へ深く突っ込んでいく。カメラは彗星を追いかけて振り向く
#   最後：彗星が地球へ消えるところで、八芒星が瞬きながら消える
#
# 軌道は「CometPath」というベジエカーブ（点3つ）。頭・尾・火花はぜんぶこのカーブの上を進む。
#   形を変えたいときは、設定の APPROACH_FROM・DIVE_ANGLE・DIVE_LENGTH を変えて実行し直すのがいちばん確か
#   （カーブの点を手で動かすと、尾の長さの計算がずれる）
#
# よく変えるところは、すぐ下の「設定」にまとめています。
# ★の色を変える：いちばん下の RARITY を 3〜6 にして実行し直す
#   （またはシェーダーエディターで、どれかの彗星のマテリアルの中の「CometColor」グループの色を変える＝全部変わる）
# 4本まとめて書き出す：RENDER_ALL = True にして実行（時間がかかります）
# 光のにじみ（昔の EEVEE のブルーム）はコンポジットの Glare。ビューポートで見るには、
#   ビューポートシェーディングの「コンポジター」を「カメラ」にする
# 火花はジオメトリノードのシミュレーション。ビューポートでは 1 フレーム目から再生すると出る

import math
import os

import bmesh
import bpy
from mathutils import Euler, Matrix, Vector

# ===================== 設定 =====================
FPS = 30
# 時間（フレーム）：四芒星 → 少し待つ → 彗星が飛んでくる → 通り過ぎる → 地球へ → 八芒星が瞬いて消える
INTRO_FRAMES = 18  # はじめの四芒星（大きくなりながら回転して小さく消える）
COMET_DELAY = 0.1  # 四芒星が消えてから、彗星が動きだすまで（秒）＝ t
APPROACH_FRAMES = 59  # 動きだしてから、カメラのそばを通り過ぎるまで
AFTER_FRAMES = 60  # 通り過ぎてから、地球へ消えはじめるまで
OUTRO_FRAMES = 26  # 地球へ消えるときの八芒星（瞬きながら消える）
STAR_TURNS = 0.5  # 四芒星の回転の数
STAR_SIZE = 0.32  # 四芒星の大きさ（画面の横に対して）
GLINT_SIZE = 0.3  # 八芒星の大きさ（画面の横に対して）
MOVE_START = 1 + INTRO_FRAMES + round(COMET_DELAY * FPS)
PASS_FRAME = MOVE_START + APPROACH_FRAMES  # カメラのそばを通り過ぎるフレーム
OUTRO_START = PASS_FRAME + AFTER_FRAMES
END_FRAME = OUTRO_START + OUTRO_FRAMES
APPROACH_FROM = Vector((2.4, 140.0, 150.0))  # 彗星が出てくるところ（カメラの前・遠く・上）
PASS_POINT = Vector((2.4, 0.0, 1.8))  # カメラのそばを通る点（右に2.4m・上に1.8m＝約3m）
DIVE_ANGLE = 90.0  # 地球へ入っていく角度（水平から下へ、度）。大きいほど深く突っ込む
DIVE_LENGTH = 720.0  # 通り過ぎてから進む長さ（m）。長いほどカーブがゆるい
EASE_IN = 2.0  # 向かってくるときのイーズ。大きいほど「遠くはゆっくり → 通り過ぎで一気に」が極端
AFTER_SLOW = 0.55  # 通り過ぎたあと、最後の速さ（通り過ぎたときの何倍か）。1 で同じ速さのまま、小さいほど減速
TAIL_LENGTH = 84.0  # 尾の長さ（m）
HEAD_SIZE = 1.0  # 頭の大きさ（倍）

LENS = 18.0  # レンズ（mm）。小さいほど広角で、通り過ぎるときの迫力が出る
FOLLOW = 0.3  # カメラが彗星を追いかける速さ（0〜1。大きいほどすぐ追いつく）
FOLLOW_PASS = 0.6  # 通り過ぎるあいだの追いかける速さ
END_LOOK_DOWN = -5.0  # 最後に彗星より下を見る角度（度）。＋で地球が多く映り彗星は上のほうに、－で地平線が入り彗星は下のほうに
SHAKE = 0.035  # 通り過ぎるときの揺れ（ラジアン）

# 地球：カメラは回るだけで動かないので、地球を縮めても見た目は同じ（1/1000 にして描きやすくしている）
EARTH_RADIUS = 6371.0
ALTITUDE = 1500.0  # 地球の表面からの高さ。大きいほど地球が丸く見える（本物の成層圏 30 だと、ほぼ平ら）
EARTH_TILT = 40.0  # 北極を奥（地平線の近く）へ傾ける角度（度）。北半球が見える
EARTH_TEXTURE = ""  # 地球の画像（正距円筒図法。NASA の Blue Marble など）を使うときはパスを入れる。空なら作り物の地球

ENGINE = "EEVEE"  # "EEVEE"（速い）か "CYCLES"（きれい・遅い）
RES = (1080, 1920)  # 縦長
OUTPUT_DIR = "//gacha/"  # 書き出し先（// は .blend と同じフォルダ。保存していなければホームの gumiben_gacha）
RENDER_ALL = False  # True で ★3〜★6 を順に書き出す（star3.mp4〜star6.mp4）

# ★ごとの色（アプリのレア度の色に合わせた。sRGB の16進）
COLORS = {3: "#3a7bd5", 4: "#8458d8", 5: "#f2c94c", 6: "#e5383b"}
RARITY = 3
# ================================================


def srgb(hexstr, boost=1.0):
    """#rrggbb → シェーダー用（リニア）の色"""
    h = hexstr.lstrip("#")
    out = []
    for i in (0, 2, 4):
        c = int(h[i : i + 2], 16) / 255
        c = c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
        out.append(c * boost)
    return (*out, 1.0)


# ---------- 片付け ----------
sc = bpy.context.scene
for ob in list(bpy.data.objects):
    bpy.data.objects.remove(ob, do_unlink=True)
for coll in (bpy.data.meshes, bpy.data.materials, bpy.data.curves, bpy.data.particles, bpy.data.cameras, bpy.data.lights):
    for d in list(coll):
        if d.users == 0:
            coll.remove(d)
for ng in list(bpy.data.node_groups):
    if ng.name.startswith(("CometColor", "GumibenComp", "CometSparks")):
        bpy.data.node_groups.remove(ng)

sc.render.fps = FPS
sc.frame_start = 1
sc.frame_end = END_FRAME
sc.render.resolution_x, sc.render.resolution_y = RES
sc.render.resolution_percentage = 100
sc.render.use_motion_blur = True
sc.render.motion_blur_shutter = 0.5
try:
    sc.view_settings.view_transform = "Standard"  # 色をあざやかに（AgX だと淡くなる）
except Exception:
    pass


def link(ob):
    sc.collection.objects.link(ob)
    return ob


def new_mat(name):
    m = bpy.data.materials.new(name)
    try:
        m.use_nodes = True
    except Exception:
        pass
    nt = m.node_tree
    nt.nodes.clear()
    try:
        m.surface_render_method = "BLENDED"
    except Exception:
        try:
            m.blend_method = "BLEND"
        except Exception:
            pass
    m.use_backface_culling = False
    return m, nt


def node(nt, kind, x=0, y=0, **inputs):
    n = nt.nodes.new(kind)
    n.location = (x, y)
    for k, v in inputs.items():
        n.inputs[k].default_value = v
    return n


def fcurves_of(idblock):
    """アニメーションの曲線（Blender 4.4 以降の新しい形にも対応）"""
    ad = idblock.animation_data
    if not ad or not ad.action:
        return []
    act = ad.action
    try:
        return list(act.fcurves)
    except Exception:
        pass
    from bpy_extras import anim_utils

    cb = anim_utils.action_get_channelbag_for_slot(act, ad.action_slot)
    return list(cb.fcurves) if cb else []


# ---------- 色（全部の彗星のマテリアルがこれを使う） ----------
color_group = bpy.data.node_groups.new("CometColor", "ShaderNodeTree")
color_group.interface.new_socket("Color", in_out="OUTPUT", socket_type="NodeSocketColor")
color_group.interface.new_socket("Light", in_out="OUTPUT", socket_type="NodeSocketColor")
_cg_out = color_group.nodes.new("NodeGroupOutput")
_cg_rgb = color_group.nodes.new("ShaderNodeRGB")
_cg_rgb.name = "RarityColor"
_cg_mix = color_group.nodes.new("ShaderNodeMix")
_cg_mix.data_type = "RGBA"
_cg_mix.inputs["Factor"].default_value = 0.55
_cg_mix.inputs["B"].default_value = (1, 1, 1, 1)
color_group.links.new(_cg_rgb.outputs[0], _cg_out.inputs["Color"])
color_group.links.new(_cg_rgb.outputs[0], _cg_mix.inputs["A"])
color_group.links.new(_cg_mix.outputs["Result"], _cg_out.inputs["Light"])


def set_rarity(n):
    _cg_rgb.outputs[0].default_value = srgb(COLORS[n])


set_rarity(RARITY)


def color_node(nt, x, y):
    g = nt.nodes.new("ShaderNodeGroup")
    g.node_tree = color_group
    g.location = (x, y)
    return g


# ---------- 軌道（ベジエカーブ、点3つ） ----------
from mathutils.geometry import interpolate_bezier

appr = (PASS_POINT - APPROACH_FROM).normalized()  # 向かってくる向き
flat = Vector((appr.x, appr.y, 0)).normalized()
dive = (flat * math.cos(math.radians(DIVE_ANGLE)) + Vector((0, 0, -math.sin(math.radians(DIVE_ANGLE))))).normalized()
P0, P1 = APPROACH_FROM, PASS_POINT
P2 = P1 + appr * (DIVE_LENGTH * 0.3) + dive * (DIVE_LENGTH * 0.8)
d01 = (P1 - P0).length
H = [  # (点, 左のハンドル, 右のハンドル)
    (P0, P0 - appr * 20, P0 + appr * (d01 * 0.35)),
    (P1, P1 - appr * (d01 * 0.35), P1 + appr * (DIVE_LENGTH * 0.4)),
    (P2, P2 - dive * (DIVE_LENGTH * 0.45), P2 + dive * (DIVE_LENGTH * 0.3)),
    (P2 + dive * 1500, P2 + dive * 1200, P2 + dive * 1600),  # その先はまっすぐ（はみ出さないように長く）
]
cu = bpy.data.curves.new("CometPath", "CURVE")
cu.dimensions = "3D"
cu.resolution_u = 64
try:
    cu.use_path = False  # 子にしたものを勝手に動かさない（カーブモディファイアーには要らない）
except Exception:
    pass
sp = cu.splines.new("BEZIER")
sp.bezier_points.add(len(H) - 1)
for bp, (co, hl, hr) in zip(sp.bezier_points, H):
    bp.handle_left_type = bp.handle_right_type = "FREE"
    bp.co, bp.handle_left, bp.handle_right = co, hl, hr
path = link(bpy.data.objects.new("CometPath", cu))
path.hide_render = True

# カーブの上の点を細かく並べて、長さを測る（Blender がカーブモディファイアーで使うのと同じ細かさ）
pts = []
seg_end = []
for a, b in zip(H, H[1:]):
    seg = interpolate_bezier(a[0], a[2], b[1], b[0], cu.resolution_u + 1)
    pts.extend(seg if not pts else seg[1:])
    seg_end.append(len(pts) - 1)
acc = [0.0]
for a, b in zip(pts, pts[1:]):
    acc.append(acc[-1] + (b - a).length)
S_PASS = acc[seg_end[0]]


def point_at(s_):
    """カーブのはじめから長さ s のところ"""
    s_ = max(0.0, min(acc[-1], s_))
    lo, hi = 0, len(acc) - 1
    while hi - lo > 1:
        mid = (lo + hi) // 2
        if acc[mid] <= s_:
            lo = mid
        else:
            hi = mid
    f = (s_ - acc[lo]) / max(1e-9, acc[hi] - acc[lo])
    return pts[lo].lerp(pts[hi], f)


# 速さ：通り過ぎるまで s = S_PASS·u^EASE_IN（遠くはゆっくり、通り過ぎでいちばん速い）。
#   そのあとは、通り過ぎたときの速さから少しずつ落ちる（最後に AFTER_SLOW 倍）。止まらずに地球へ突っ込む
T1 = APPROACH_FRAMES
T2 = AFTER_FRAMES
V_PASS = S_PASS * EASE_IN / T1  # 通り過ぎたときの速さ（m/フレーム）
TAU = T2 / math.log(1 / AFTER_SLOW) if AFTER_SLOW < 0.999 else None


def s_at(f):
    """フレーム f で、頭がカーブの上を進んだ長さ"""
    if f <= PASS_FRAME:
        u = max(0.0, (f - MOVE_START) / T1)
        return S_PASS * u**EASE_IN
    t = f - PASS_FRAME
    if TAU is None:
        return S_PASS + V_PASS * t
    return S_PASS + V_PASS * TAU * (1 - math.exp(-t / TAU))


def key_along(ob):
    """カーブモディファイアーの付いたものを、毎フレーム「進んだ長さ」だけ X に動かす"""
    for f in range(1, END_FRAME + 1):
        ob.location = (s_at(f), 0, 0)
        ob.keyframe_insert("location", index=0, frame=f)
    for fc in fcurves_of(ob):
        for k in fc.keyframe_points:
            k.interpolation = "LINEAR"


def on_path(ob):
    mod = ob.modifiers.new("Path", "CURVE")
    mod.object = path
    mod.deform_axis = "POS_X"
    key_along(ob)
    return ob


# 頭の位置を決める点（点1つのメッシュ。尾と同じしくみでカーブの上を進む）→ 頭はこの点の子
_am = bpy.data.meshes.new("CometAnchor")
_am.from_pydata([(0, 0, 0)], [], [])
anchor = on_path(link(bpy.data.objects.new("CometAnchor", _am)))
anchor.hide_render = True
head = link(bpy.data.objects.new("CometHead", None))
head.parent = anchor
head.parent_type = "VERTEX"
head.parent_vertices[0] = 0
head.matrix_parent_inverse = Matrix.Identity(4)
head.location = (0, 0, 0)


def sphere(name, r, segs=32, rings=16):
    me = bpy.data.meshes.new(name)
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=segs, v_segments=rings, radius=r)
    for fa in bm.faces:
        fa.smooth = True
    bm.to_mesh(me)
    bm.free()
    return link(bpy.data.objects.new(name, me))


def glow_material(name, strength, power, white=0.0, flicker=True):
    """ふちが透明な光（Layer Weight の Facing で、球の形を消す）"""
    m, nt = new_mat(name)
    out = node(nt, "ShaderNodeOutputMaterial", 900, 0)
    add = node(nt, "ShaderNodeAddShader", 700, 0)
    tr = node(nt, "ShaderNodeBsdfTransparent", 500, 120)
    em = node(nt, "ShaderNodeEmission", 500, -60)
    lw = node(nt, "ShaderNodeLayerWeight", -300, -200, Blend=0.5)
    inv = node(nt, "ShaderNodeMath", -100, -200)
    inv.operation = "SUBTRACT"
    inv.inputs[0].default_value = 1.0
    pw = node(nt, "ShaderNodeMath", 100, -200)
    pw.operation = "POWER"
    pw.inputs[1].default_value = power
    mul = node(nt, "ShaderNodeMath", 300, -200)
    mul.operation = "MULTIPLY"
    mul.inputs[1].default_value = strength
    col = color_node(nt, 100, 0)
    mix = node(nt, "ShaderNodeMix", 300, 0)
    mix.data_type = "RGBA"
    mix.inputs["Factor"].default_value = white
    mix.inputs["B"].default_value = (1, 1, 1, 1)
    nt.links.new(lw.outputs["Facing"], inv.inputs[1])
    nt.links.new(inv.outputs[0], pw.inputs[0])
    src = pw.outputs[0]
    if flicker:
        # ゆらぐ光：4D ノイズを時間で動かす
        tc = node(nt, "ShaderNodeTexCoord", -500, -420)
        nz = node(nt, "ShaderNodeTexNoise", -300, -420, Scale=2.5, Detail=4.0)
        nz.noise_dimensions = "4D"
        drv = nz.inputs["W"].driver_add("default_value").driver
        drv.expression = "frame/6"
        mr = node(nt, "ShaderNodeMapRange", -100, -420)
        mr.inputs["To Min"].default_value = 0.55
        mr.inputs["To Max"].default_value = 1.35
        m2 = node(nt, "ShaderNodeMath", 150, -380)
        m2.operation = "MULTIPLY"
        nt.links.new(tc.outputs["Object"], nz.inputs["Vector"])
        nt.links.new(nz.outputs["Fac"], mr.inputs["Value"])
        nt.links.new(pw.outputs[0], m2.inputs[0])
        nt.links.new(mr.outputs[0], m2.inputs[1])
        src = m2.outputs[0]
    nt.links.new(src, mul.inputs[0])
    nt.links.new(col.outputs["Light"], mix.inputs["A"])
    nt.links.new(mix.outputs["Result"], em.inputs["Color"])
    nt.links.new(mul.outputs[0], em.inputs["Strength"])
    nt.links.new(tr.outputs[0], add.inputs[0])
    nt.links.new(em.outputs[0], add.inputs[1])
    nt.links.new(add.outputs[0], out.inputs["Surface"])
    return m


def parent_to_head(ob):
    ob.parent = head
    ob.location = (0, 0, 0)
    return ob


# 頭：白い芯 ＋ ゆらぐ光 2枚
core = parent_to_head(sphere("CometCore", 0.32 * HEAD_SIZE))
core.data.materials.append(glow_material("M_Core", 8.0, 0.6, white=0.6, flicker=False))
g1 = parent_to_head(sphere("CometGlow", 1.0 * HEAD_SIZE))
g1.data.materials.append(glow_material("M_Glow", 2.0, 2.4, white=0.0))
g2 = parent_to_head(sphere("CometHalo", 2.2 * HEAD_SIZE))
g2.data.materials.append(glow_material("M_Halo", 0.5, 3.5, white=0.0))


# ---------- 尾（筒をカーブに沿わせる。UV の u が頭 0 → 尾 1） ----------
def tail_mesh(name, length, r_head, r_max, rings=140, segs=24):
    me = bpy.data.meshes.new(name)
    bm = bmesh.new()
    uv = bm.loops.layers.uv.new("UVMap")
    grid = []
    for i in range(rings + 1):
        u = i / rings
        # 頭のところは丸く、少し先で太く、先へいくほど細く
        if u < 0.12:
            r = r_head + (r_max - r_head) * math.sin(u / 0.12 * math.pi / 2)
        else:
            r = r_max * (1 - (u - 0.12) / 0.88) ** 1.3 + 0.03
        x = -u * length
        row = []
        for j in range(segs):
            a = j / segs * math.tau
            row.append(bm.verts.new((x, math.cos(a) * r, math.sin(a) * r)))
        grid.append(row)
    tip = bm.verts.new((0.35 * r_head, 0, 0))
    for i in range(rings):
        for j in range(segs):
            j2 = (j + 1) % segs
            fa = bm.faces.new((grid[i][j], grid[i][j2], grid[i + 1][j2], grid[i + 1][j]))
            fa.smooth = True
            for lp, (uu, vv) in zip(fa.loops, ((i, j), (i, j + 1), (i + 1, j + 1), (i + 1, j))):
                lp[uv].uv = (uu / rings, vv / segs)
    for j in range(segs):
        fa = bm.faces.new((tip, grid[0][(j + 1) % segs], grid[0][j]))
        fa.smooth = True
        for lp in fa.loops:
            lp[uv].uv = (0.0, j / segs)
    bm.to_mesh(me)
    bm.free()
    ob = on_path(link(bpy.data.objects.new(name, me)))
    return ob


def tail_material(name, strength, stretch, speed, white, edge):
    """頭から尾へ：明るい → 色 → 透明。流れるノイズで筋に、ふちは透明（筒の形を消す）"""
    m, nt = new_mat(name)
    out = node(nt, "ShaderNodeOutputMaterial", 1300, 0)
    add = node(nt, "ShaderNodeAddShader", 1100, 0)
    tr = node(nt, "ShaderNodeBsdfTransparent", 900, 150)
    em = node(nt, "ShaderNodeEmission", 900, -50)
    tc = node(nt, "ShaderNodeTexCoord", -900, 0)
    sep = node(nt, "ShaderNodeSeparateXYZ", -700, 0)
    # 尾に沿った明るさ（u：0 頭 → 1 尾）
    ramp = node(nt, "ShaderNodeValToRGB", -400, 250)
    cr = ramp.color_ramp
    cr.elements[0].position, cr.elements[0].color = 0.0, (1, 1, 1, 1)
    cr.elements[1].position, cr.elements[1].color = 1.0, (0, 0, 0, 1)
    e = cr.elements.new(0.08)
    e.color = (0.9, 0.9, 0.9, 1)
    e = cr.elements.new(0.45)
    e.color = (0.35, 0.35, 0.35, 1)
    # 流れる筋：u を引き伸ばしたノイズを、時間で尾のほうへ流す
    comb = node(nt, "ShaderNodeCombineXYZ", -400, -100)
    shift = node(nt, "ShaderNodeMath", -550, -50)
    shift.operation = "SUBTRACT"
    drv = shift.inputs[1].driver_add("default_value").driver
    drv.expression = f"frame*{speed}"
    nz = node(nt, "ShaderNodeTexNoise", -200, -100, Scale=1.0, Detail=6.0, Roughness=0.6)
    sx = node(nt, "ShaderNodeMath", -400, -300)
    sx.operation = "MULTIPLY"
    sx.inputs[1].default_value = 7.0  # 筋の細かさ（ぐるっと回る向き）
    nmr = node(nt, "ShaderNodeMapRange", 0, -100)
    nmr.inputs["From Min"].default_value = 0.35
    nmr.inputs["From Max"].default_value = 0.75
    nmr.inputs["To Min"].default_value = 0.15
    nmr.inputs["To Max"].default_value = 1.0
    # ふちを透明に
    lw = node(nt, "ShaderNodeLayerWeight", -200, -400, Blend=0.5)
    inv = node(nt, "ShaderNodeMath", 0, -400)
    inv.operation = "SUBTRACT"
    inv.inputs[0].default_value = 1.0
    pw = node(nt, "ShaderNodeMath", 200, -400)
    pw.operation = "POWER"
    pw.inputs[1].default_value = edge
    m1 = node(nt, "ShaderNodeMath", 250, 100)
    m1.operation = "MULTIPLY"
    m2 = node(nt, "ShaderNodeMath", 450, 0)
    m2.operation = "MULTIPLY"
    m3 = node(nt, "ShaderNodeMath", 650, 0)
    m3.operation = "MULTIPLY"
    m3.inputs[1].default_value = strength
    col = color_node(nt, 250, 300)
    cmix = node(nt, "ShaderNodeMix", 650, 250)
    cmix.data_type = "RGBA"
    cm_f = node(nt, "ShaderNodeMath", 450, 300)
    cm_f.operation = "MULTIPLY"
    cm_f.inputs[1].default_value = white
    L = nt.links.new
    L(tc.outputs["UV"], sep.inputs[0])
    L(sep.outputs["X"], ramp.inputs["Fac"])
    L(sep.outputs["X"], shift.inputs[0])
    L(sep.outputs["Y"], sx.inputs[0])
    L(sx.outputs[0], comb.inputs["Y"])
    sxu = node(nt, "ShaderNodeMath", -550, -200)
    sxu.operation = "MULTIPLY"
    sxu.inputs[1].default_value = 1.0 / stretch
    L(shift.outputs[0], sxu.inputs[0])
    L(sxu.outputs[0], comb.inputs["X"])
    L(comb.outputs[0], nz.inputs["Vector"])
    L(nz.outputs["Fac"], nmr.inputs["Value"])
    L(ramp.outputs["Color"], m1.inputs[0])
    L(nmr.outputs[0], m1.inputs[1])
    L(lw.outputs["Facing"], inv.inputs[1])
    L(inv.outputs[0], pw.inputs[0])
    L(m1.outputs[0], m2.inputs[0])
    L(pw.outputs[0], m2.inputs[1])
    L(m2.outputs[0], m3.inputs[0])
    # 頭に近いほど白っぽく
    L(ramp.outputs["Color"], cm_f.inputs[0])
    L(cm_f.outputs[0], cmix.inputs["Factor"])
    L(col.outputs["Color"], cmix.inputs["A"])
    cmix.inputs["B"].default_value = (1, 1, 1, 1)
    L(cmix.outputs["Result"], em.inputs["Color"])
    L(m3.outputs[0], em.inputs["Strength"])
    L(tr.outputs[0], add.inputs[0])
    L(em.outputs[0], add.inputs[1])
    L(add.outputs[0], out.inputs["Surface"])
    return m


tail1 = tail_mesh("CometTail", TAIL_LENGTH, 0.45 * HEAD_SIZE, 1.2 * HEAD_SIZE)
tail1.data.materials.append(tail_material("M_Tail", 2.8, 0.35, 0.03, 0.3, 1.2))
tail2 = tail_mesh("CometTailCore", TAIL_LENGTH * 0.7, 0.22 * HEAD_SIZE, 0.45 * HEAD_SIZE)
tail2.data.materials.append(tail_material("M_TailCore", 4.0, 0.2, 0.05, 0.55, 1.0))
tail3 = tail_mesh("CometTailWide", TAIL_LENGTH * 1.25, 0.8 * HEAD_SIZE, 2.0 * HEAD_SIZE)
tail3.data.materials.append(tail_material("M_TailWide", 1.4, 0.6, 0.02, 0.0, 1.8))

BORN = 1 + int(INTRO_FRAMES * 0.45)  # 四芒星がいちばん大きいころに、彗星の頭が生まれる
GONE = OUTRO_START + 10  # 地球へ消え終わる


def key_presence(ob, radial_only=False):
    for f, k in ((1, 0.0), (BORN, 0.0), (BORN + 8, 1.0), (OUTRO_START, 1.0), (GONE, 0.0)):
        ob.scale = (1.0, k, k) if radial_only else (k, k, k)
        ob.keyframe_insert("scale", frame=f)


key_presence(head)
for _t in (tail1, tail2, tail3):
    key_presence(_t, radial_only=True)

# ---------- 火花（ジオメトリノードのシミュレーション。EEVEE でもだんだん小さく暗くなって消える） ----------
# しくみ：毎フレーム、頭が前のフレームから進んだあいだ（カーブの上）に SPARK_PER_FRAME 個の点を出す。
#   点は少しだけばらばらの向きに、ゆっくり流れながら、寿命に向かって小さく・暗くなる（属性 fade）。
#   ※シミュレーションなので、ビューポートでは 1 フレーム目から再生すると出る
SPARK_PER_FRAME = 34
SPARK_LIFE = (0.35, 0.9)  # 寿命（秒）
SPARK_SPREAD = 0.9  # 飛ぶ速さのばらつき（m/秒）。小さいほど彗星の通った線にそろう
SPARK_DRIFT = 2.5  # 彗星の進む向きに少しついていく速さ（m/秒）
SPARK_SIZE = (0.015, 0.05)  # 大きさ（m）

# 時計：x＝今のフレームで進んだ長さ、y＝ひとつ前のフレームで進んだ長さ（ジオメトリノードから読む）
clock = link(bpy.data.objects.new("CometClock", None))
for f in range(1, END_FRAME + 1):
    emit = 1.0 if MOVE_START < f <= OUTRO_START + 4 else 0.0
    clock.location = (s_at(f), s_at(f - 1) if f > 1 else 0.0, emit)
    clock.keyframe_insert("location", frame=f)
for fc in fcurves_of(clock):
    for k in fc.keyframe_points:
        k.interpolation = "LINEAR"
clock.hide_render = True

# 火花のマテリアル：ふちが透けた光の玉。明るさは fade（寿命の残り）で下がる
sm, snt = new_mat("M_Spark")
_o = node(snt, "ShaderNodeOutputMaterial", 900, 0)
_add = node(snt, "ShaderNodeAddShader", 700, 0)
_tr = node(snt, "ShaderNodeBsdfTransparent", 500, 120)
_e = node(snt, "ShaderNodeEmission", 500, -60)
_at = node(snt, "ShaderNodeAttribute", -200, -250)
_at.attribute_type = "INSTANCER"
_at.attribute_name = "fade"
_lw = node(snt, "ShaderNodeLayerWeight", -200, -450, Blend=0.5)
_inv = node(snt, "ShaderNodeMath", 0, -450)
_inv.operation = "SUBTRACT"
_inv.inputs[0].default_value = 1.0
_pw = node(snt, "ShaderNodeMath", 150, -450)
_pw.operation = "POWER"
_pw.inputs[1].default_value = 1.5
_m1 = node(snt, "ShaderNodeMath", 150, -250)
_m1.operation = "MULTIPLY"
_m2 = node(snt, "ShaderNodeMath", 320, -250)
_m2.operation = "MULTIPLY"
_m2.inputs[1].default_value = 7.0
_c = color_node(snt, 250, 100)
snt.links.new(_at.outputs["Fac"], _m1.inputs[0])
snt.links.new(_lw.outputs["Facing"], _inv.inputs[1])
snt.links.new(_inv.outputs[0], _pw.inputs[0])
snt.links.new(_pw.outputs[0], _m1.inputs[1])
snt.links.new(_m1.outputs[0], _m2.inputs[0])
snt.links.new(_m2.outputs[0], _e.inputs["Strength"])
snt.links.new(_c.outputs["Color"], _e.inputs["Color"])
snt.links.new(_tr.outputs[0], _add.inputs[0])
snt.links.new(_e.outputs[0], _add.inputs[1])
snt.links.new(_add.outputs[0], _o.inputs["Surface"])


def gn_sock(sockets, name, kind=None):
    """名前（と種類）で、使われているソケットを探す"""
    cands = [x for x in sockets if x.name == name and (kind is None or x.type == kind)]
    on = [x for x in cands if getattr(x, "enabled", True)]
    return (on or cands)[0]


def build_sparks():
    tree = bpy.data.node_groups.new("CometSparks", "GeometryNodeTree")
    tree.interface.new_socket("Geometry", in_out="INPUT", socket_type="NodeSocketGeometry")
    tree.interface.new_socket("Geometry", in_out="OUTPUT", socket_type="NodeSocketGeometry")
    N = tree.nodes
    Lk = tree.links.new

    def n(kind, x, y, **props):
        nd = N.new(kind)
        nd.location = (x, y)
        for k, v in props.items():
            setattr(nd, k, v)
        return nd

    def math(op, x, y, a=None, b=None, vec=False):
        nd = n("ShaderNodeVectorMath" if vec else "ShaderNodeMath", x, y, operation=op)
        for i, v in ((0, a), (1, b)):
            if v is None:
                continue
            if hasattr(v, "is_output"):
                Lk(v, nd.inputs[i])
            else:
                nd.inputs[i].default_value = v
        return nd

    def named(name, dtype, x, y):
        nd = n("GeometryNodeInputNamedAttribute", x, y, data_type=dtype)
        nd.inputs["Name"].default_value = name
        return gn_sock(nd.outputs, "Attribute")

    def store(geo, name, dtype, value, x, y, domain="POINT"):
        nd = n("GeometryNodeStoreNamedAttribute", x, y, data_type=dtype, domain=domain)
        Lk(geo, nd.inputs["Geometry"])
        nd.inputs["Name"].default_value = name
        v_in = gn_sock(nd.inputs, "Value")
        if hasattr(value, "is_output"):
            Lk(value, v_in)
        else:
            v_in.default_value = value
        return nd.outputs["Geometry"]

    def rand(dtype, lo, hi, seed, x, y, kind):
        nd = n("FunctionNodeRandomValue", x, y, data_type=dtype)
        gn_sock(nd.inputs, "Min", kind).default_value = lo
        gn_sock(nd.inputs, "Max", kind).default_value = hi
        Lk(seed, gn_sock(nd.inputs, "Seed"))
        return gn_sock(nd.outputs, "Value", kind)

    gout = n("NodeGroupOutput", 2600, 0)
    time = n("GeometryNodeInputSceneTime", -1600, 600)
    frame_i = math("FLOOR", -1400, 600, time.outputs["Frame"])
    seed0 = frame_i.outputs[0]

    path_info = n("GeometryNodeObjectInfo", -1600, 300)
    path_info.inputs["Object"].default_value = path
    clk = n("GeometryNodeObjectInfo", -1600, 0)
    clk.inputs["Object"].default_value = clock
    clk_xyz = n("ShaderNodeSeparateXYZ", -1400, 0)
    Lk(clk.outputs["Location"], clk_xyz.inputs[0])

    # ---- 新しい点：前のフレームの位置〜今の位置のあいだに並べる
    pts = n("GeometryNodePoints", -1200, -300)
    cnt = math("MULTIPLY", -1200, -150, clk_xyz.outputs["Z"], float(SPARK_PER_FRAME))
    Lk(cnt.outputs[0], pts.inputs["Count"])
    idx = n("GeometryNodeInputIndex", -1400, -500)
    frac = math("DIVIDE", -1200, -500, idx.outputs[0], float(SPARK_PER_FRAME))
    jit = rand("FLOAT", 0.0, 1.0 / SPARK_PER_FRAME, seed0, -1200, -700, "VALUE")
    frac2 = math("ADD", -1000, -500, frac.outputs[0], jit)
    span = math("SUBTRACT", -1200, -100, clk_xyz.outputs["X"], clk_xyz.outputs["Y"])
    along = math("MULTIPLY", -800, -300, span.outputs[0], frac2.outputs[0])
    length = math("ADD", -600, -300, clk_xyz.outputs["Y"], along.outputs[0])
    samp = n("GeometryNodeSampleCurve", -400, -300, mode="LENGTH")
    try:
        samp.use_all_curves = True
    except Exception:
        pass
    Lk(path_info.outputs["Geometry"], samp.inputs["Curves"])
    Lk(length.outputs[0], samp.inputs["Length"])
    # 頭の光の中から出るように、少しずらす
    off = rand("FLOAT_VECTOR", (-0.45, -0.45, -0.45), (0.45, 0.45, 0.45), seed0, -400, -550, "VECTOR")
    pos = math("ADD", -200, -300, samp.outputs["Position"], off, vec=True)
    setp = n("GeometryNodeSetPosition", 0, -200)
    Lk(pts.outputs[0], setp.inputs["Geometry"])
    Lk(pos.outputs[0], setp.inputs["Position"])
    # 速さ：進む向きに少し＋小さなばらつき
    drift = math("SCALE", -200, -650, samp.outputs["Tangent"], vec=True)
    drift.inputs["Scale"].default_value = SPARK_DRIFT
    seed1 = math("ADD", -1200, 800, seed0, 7919.0)
    spread = rand("FLOAT_VECTOR", (-SPARK_SPREAD,) * 3, (SPARK_SPREAD,) * 3, seed1.outputs[0], -200, -850, "VECTOR")
    vel0 = math("ADD", 0, -700, drift.outputs[0], spread, vec=True)
    g = setp.outputs[0]
    g = store(g, "vel", "FLOAT_VECTOR", vel0.outputs[0], 200, -200)
    g = store(g, "age", "FLOAT", 0.0, 400, -200)
    seed2 = math("ADD", -1200, 1000, seed0, 104729.0)
    life = rand("FLOAT", SPARK_LIFE[0], SPARK_LIFE[1], seed2.outputs[0], 400, -450, "VALUE")
    g = store(g, "life", "FLOAT", life, 600, -200)
    seed3 = math("ADD", -1200, 1200, seed0, 15485863.0)
    size = rand("FLOAT", SPARK_SIZE[0], SPARK_SIZE[1], seed3.outputs[0], 600, -450, "VALUE")
    g = store(g, "size", "FLOAT", size, 800, -200)
    # id（モーションブラー用）：フレーム×1000＋番号
    fid = math("MULTIPLY", 600, -650, seed0, 1000.0)
    fid2 = math("ADD", 800, -650, fid.outputs[0], idx.outputs[0])
    new_pts = store(g, "id", "INT", fid2.outputs[0], 1000, -200)

    # ---- シミュレーション：前からの点を動かし、年をとらせ、寿命が来たら消す
    sin = n("GeometryNodeSimulationInput", 0, 300)
    sout = n("GeometryNodeSimulationOutput", 1600, 300)
    sin.pair_with_output(sout)
    # 日本語の画面で「新規データ名を翻訳」がオンだと、最初の項目の名前が「ジオメトリ」になるので英語に戻す
    if len(sout.state_items) == 0:
        sout.state_items.new("GEOMETRY", "Geometry")
    sout.state_items[0].name = "Geometry"
    dt = sin.outputs["Delta Time"]
    old = sin.outputs["Geometry"]
    vel = named("vel", "FLOAT_VECTOR", 200, 500)
    step = math("SCALE", 400, 500, vel, vec=True)
    Lk(dt, step.inputs["Scale"])
    mv = n("GeometryNodeSetPosition", 600, 300)
    Lk(old, mv.inputs["Geometry"])
    Lk(step.outputs[0], mv.inputs["Offset"])
    damp = math("SCALE", 600, 600, vel, vec=True)
    damp.inputs["Scale"].default_value = 0.94
    g = store(mv.outputs[0], "vel", "FLOAT_VECTOR", damp.outputs[0], 800, 300)
    age = named("age", "FLOAT", 800, 600)
    age2 = math("ADD", 1000, 600, age, dt)
    g = store(g, "age", "FLOAT", age2.outputs[0], 1000, 300)
    age3 = named("age", "FLOAT", 1100, 700)
    lif = named("life", "FLOAT", 1100, 800)
    dead = math("GREATER_THAN", 1250, 700, age3, lif)
    dl = n("GeometryNodeDeleteGeometry", 1250, 300, domain="POINT")
    Lk(g, dl.inputs["Geometry"])
    Lk(dead.outputs[0], dl.inputs["Selection"])
    join = n("GeometryNodeJoinGeometry", 1450, 300)
    Lk(new_pts, join.inputs[0])
    Lk(dl.outputs[0], join.inputs[0])
    Lk(join.outputs[0], gn_sock(sout.inputs, "Geometry"))

    # ---- 見た目：光の玉を並べる。大きさと明るさは寿命の残り（fade）で、だんだん小さく暗く
    a4 = named("age", "FLOAT", 1700, 600)
    l4 = named("life", "FLOAT", 1700, 700)
    ratio = math("DIVIDE", 1850, 650, a4, l4)
    fade = math("SUBTRACT", 2000, 650, 1.0, ratio.outputs[0])
    fade.use_clamp = True
    shrink = math("POWER", 2150, 650, fade.outputs[0], 0.7)
    sz = named("size", "FLOAT", 2000, 800)
    scl = math("MULTIPLY", 2300, 700, sz, shrink.outputs[0])
    ico = n("GeometryNodeMeshIcoSphere", 1800, 100)
    ico.inputs["Radius"].default_value = 1.0
    ico.inputs["Subdivisions"].default_value = 2
    smat = n("GeometryNodeSetMaterial", 2000, 100)
    Lk(ico.outputs["Mesh"], smat.inputs["Geometry"])
    smat.inputs["Material"].default_value = sm
    inst = n("GeometryNodeInstanceOnPoints", 2300, 300)
    Lk(gn_sock(sout.outputs, "Geometry"), inst.inputs["Points"])
    Lk(smat.outputs[0], inst.inputs["Instance"])
    Lk(scl.outputs[0], inst.inputs["Scale"])
    g = store(inst.outputs[0], "fade", "FLOAT", fade.outputs[0], 2450, 300, domain="INSTANCE")
    Lk(g, gout.inputs[0])
    return tree


sparks = link(bpy.data.objects.new("CometSparks", bpy.data.meshes.new("CometSparks")))
gn = sparks.modifiers.new("Sparks", "NODES")
gn.node_group = build_sparks()

# ---------- 四芒星（はじめ）と八芒星（地球へ消えるとき） ----------
def star_material(name, kind):
    """kind='four'：ふちがへこんだ四芒星（|x|^(2/3)+|y|^(2/3) の形）／'eight'：長い光4本＋短い斜め4本の瞬き"""
    m, nt = new_mat(name)
    L = nt.links.new
    out = node(nt, "ShaderNodeOutputMaterial", 1400, 0)
    add = node(nt, "ShaderNodeAddShader", 1200, 0)
    tr = node(nt, "ShaderNodeBsdfTransparent", 1000, 150)
    em = node(nt, "ShaderNodeEmission", 1000, -50)
    col = color_node(nt, 600, 150)
    cmix = node(nt, "ShaderNodeMix", 800, 150)
    cmix.data_type = "RGBA"
    cmix.inputs["Factor"].default_value = 0.4
    cmix.inputs["B"].default_value = (1, 1, 1, 1)
    L(col.outputs["Color"], cmix.inputs["A"])
    L(cmix.outputs["Result"], em.inputs["Color"])
    tc = node(nt, "ShaderNodeTexCoord", -1200, 0)
    # UV を -1〜1 に
    mp = node(nt, "ShaderNodeVectorMath", -1000, 0)
    mp.operation = "MULTIPLY_ADD"
    mp.inputs[1].default_value = (2, 2, 0)
    mp.inputs[2].default_value = (-1, -1, 0)
    L(tc.outputs["UV"], mp.inputs[0])
    # 大きさと回転は、物体ではなくここ（シェーダー）で動かす＝モーションブラーでぼやけない
    size_v = node(nt, "ShaderNodeValue", -1200, -300)
    size_v.name = size_v.label = "StarSize"  # 0〜1（1 で板いっぱい）
    angle_v = node(nt, "ShaderNodeValue", -1200, -400)
    angle_v.name = angle_v.label = "StarAngle"  # ラジアン
    rot = node(nt, "ShaderNodeVectorRotate", -900, -100)
    rot.rotation_type = "Z_AXIS"
    L(mp.outputs[0], rot.inputs["Vector"])
    L(angle_v.outputs[0], rot.inputs["Angle"])
    smax = node(nt, "ShaderNodeMath", -1000, -300)
    smax.operation = "MAXIMUM"
    smax.inputs[1].default_value = 0.0005
    L(size_v.outputs[0], smax.inputs[0])
    inv = node(nt, "ShaderNodeMath", -900, -300)
    inv.operation = "DIVIDE"
    inv.inputs[0].default_value = 1.0
    L(smax.outputs[0], inv.inputs[1])
    scl = node(nt, "ShaderNodeVectorMath", -750, -100)
    scl.operation = "SCALE"
    L(rot.outputs[0], scl.inputs[0])
    L(inv.outputs[0], scl.inputs["Scale"])
    sep = node(nt, "ShaderNodeSeparateXYZ", -600, 0)
    L(scl.outputs[0], sep.inputs[0])

    def M(op, a, b=None, x=0, y=0, clamp=False):
        nd = node(nt, "ShaderNodeMath", x, y)
        nd.operation = op
        nd.use_clamp = clamp
        for i, v in ((0, a), (1, b)):
            if v is None:
                continue
            if hasattr(v, "is_output"):
                L(v, nd.inputs[i])
            else:
                nd.inputs[i].default_value = v
        return nd.outputs[0]

    X, Y = sep.outputs["X"], sep.outputs["Y"]
    ax, ay = M("ABSOLUTE", X, x=-600, y=100), M("ABSOLUTE", Y, x=-600, y=-100)
    r = M("SQRT", M("ADD", M("MULTIPLY", X, X), M("MULTIPLY", Y, Y)), x=-400, y=-300)
    if kind == "four":
        d = M("ADD", M("POWER", ax, 0.45), M("POWER", ay, 0.45), x=-400, y=0)  # 1 がふち（小さい数ほど角がとがる）
        body = M("SUBTRACT", 1.0, M("POWER", d, 16.0), x=-200, y=0, clamp=True)  # 中は明るく、ふちはくっきり
        glow = M("POWER", M("SUBTRACT", 1.0, r, clamp=True), 6.0, x=-200, y=-300)
        val = M("ADD", M("MULTIPLY", body, 0.5), M("MULTIPLY", glow, 0.15), x=0, y=0)
    else:

        def ray(along, across, width, x, y):
            fall = M("POWER", M("SUBTRACT", 1.0, along, clamp=True), 2.5, x=x, y=y)
            thin = M("SUBTRACT", 1.0, M("MULTIPLY", across, width), x=x, y=y - 80, clamp=True)
            return M("MULTIPLY", fall, M("POWER", thin, 2.0, x=x, y=y - 160), x=x + 120, y=y)

        long_ = M("ADD", ray(ax, ay, 28.0, -400, 300), ray(ay, ax, 28.0, -400, 100))
        da = M("ABSOLUTE", M("MULTIPLY", M("ADD", X, Y), 0.7071))
        db = M("ABSOLUTE", M("MULTIPLY", M("SUBTRACT", X, Y), 0.7071))
        da2, db2 = M("MULTIPLY", da, 1.8), M("MULTIPLY", db, 1.8)
        short = M("MULTIPLY", M("ADD", ray(da2, db, 22.0, -400, -100), ray(db2, da, 22.0, -400, -300)), 0.6)
        core = M("POWER", M("SUBTRACT", 1.0, M("MULTIPLY", r, 2.2), clamp=True), 4.0, x=-200, y=-500)
        val = M("ADD", M("ADD", long_, short), M("MULTIPLY", core, 3.0), x=0, y=0)
        # 瞬き：明るさを時間でゆらす
        tw = node(nt, "ShaderNodeValue", 0, -300)
        tw.label = "瞬き"
        drv = tw.outputs[0].driver_add("default_value").driver
        drv.expression = "0.65 + 0.35*sin(frame*2.1)*sin(frame*0.77+1.3)"
        val = M("MULTIPLY", val, tw.outputs[0], x=200, y=0)
    strength = M("MULTIPLY", val, 4.0, x=600, y=-100)
    L(strength, em.inputs["Strength"])
    L(tr.outputs[0], add.inputs[0])
    L(em.outputs[0], add.inputs[1])
    L(add.outputs[0], out.inputs["Surface"])
    return m


def star_plane(name, mat):
    me = bpy.data.meshes.new(name)
    bm = bmesh.new()
    bm.loops.layers.uv.new("UVMap")  # これがないと UV が作られない
    bmesh.ops.create_grid(bm, x_segments=1, y_segments=1, size=0.5, calc_uvs=True)
    bm.to_mesh(me)
    bm.free()
    ob = link(bpy.data.objects.new(name, me))
    me.materials.append(mat)
    return ob


def screen_size(frac, dist):
    """画面の横の frac の大きさに見える、距離 dist での長さ"""
    return 2 * dist * math.tan(math.atan(18.0 / LENS * RES[0] / RES[1])) * frac


def key_star(mat, keys, interp):
    """keys: (フレーム, 大きさ 0〜1, 回転ラジアン) をマテリアルの StarSize・StarAngle に打つ"""
    nt = mat.node_tree
    sv, av = nt.nodes["StarSize"].outputs[0], nt.nodes["StarAngle"].outputs[0]
    for f, sz, ang in keys:
        sv.default_value = sz
        av.default_value = ang
        sv.keyframe_insert("default_value", frame=f)
        av.keyframe_insert("default_value", frame=f)
    for fc in fcurves_of(nt):
        for k in fc.keyframe_points:
            interp(fc, k)


# 四芒星：彗星が生まれるところ（カーブのはじめ）。板は動かさず、中の星だけ大きく・回す
star4 = star_plane("StarIntro", star_material("M_StarIntro", "four"))
star4.location = point_at(0.0)
big = screen_size(STAR_SIZE, star4.location.length)
star4.scale = (big, big, big)
peak = 1 + int(INTRO_FRAMES * 0.45)


def _i4(fc, k):
    k.interpolation = "SINE"
    k.easing = "EASE_OUT" if k.co[0] <= peak else "EASE_IN"


key_star(
    star4.active_material,
    ((1, 0.0, 0.0), (peak, 1.0, -STAR_TURNS * math.tau * 0.55), (INTRO_FRAMES + 1, 0.0, -STAR_TURNS * math.tau)),
    _i4,
)

# 八芒星：彗星が地球へ消えるところで瞬く
star8 = star_plane("StarGlint", star_material("M_StarGlint", "eight"))
_cl = star8.constraints.new("COPY_LOCATION")
_cl.target = head
glint_at = point_at(s_at(OUTRO_START + 6))
gbig = screen_size(GLINT_SIZE, glint_at.length)
star8.scale = (gbig, gbig, gbig)
_r = math.radians(35) / (END_FRAME - OUTRO_START + 2)
key_star(
    star8.active_material,
    tuple(
        (f, sz, (f - OUTRO_START + 2) * _r if f >= OUTRO_START - 2 else 0.0)
        for f, sz in ((1, 0.0), (OUTRO_START - 2, 0.0), (OUTRO_START + 6, 1.0), (OUTRO_START + 12, 0.75), (OUTRO_START + 17, 0.95), (END_FRAME, 0.0))
    ),
    lambda fc, k: setattr(k, "interpolation", "BEZIER"),
)
# 念のため、Cycles では物体のモーションブラーも切る
for _s in (star4, star8):
    try:
        _s.cycles.use_motion_blur = False
    except Exception:
        pass

# ---------- 地球 ----------
R = EARTH_RADIUS
earth = sphere("Earth", R, 256, 128)
earth.location = (0, 0, -(R + ALTITUDE))
earth.rotation_euler = (math.radians(EARTH_TILT), 0, math.radians(-20))
em_, ent = new_mat("M_Earth")
try:
    em_.surface_render_method = "DITHERED"
except Exception:
    pass
eo = node(ent, "ShaderNodeOutputMaterial", 1200, 0)
bsdf = node(ent, "ShaderNodeBsdfPrincipled", 900, 0)
bsdf.inputs["Roughness"].default_value = 0.7
if EARTH_TEXTURE and os.path.exists(bpy.path.abspath(EARTH_TEXTURE)):
    img = node(ent, "ShaderNodeTexImage", 500, 0)
    img.image = bpy.data.images.load(bpy.path.abspath(EARTH_TEXTURE))
    ent.links.new(img.outputs["Color"], bsdf.inputs["Base Color"])
else:
    # 作り物の地球：海・陸・北極の氷・雲
    tc = node(ent, "ShaderNodeTexCoord", -900, 0)
    nrm = node(ent, "ShaderNodeVectorMath", -700, 0)
    nrm.operation = "NORMALIZE"
    land = node(ent, "ShaderNodeTexNoise", -500, 200, Scale=1.6, Detail=9.0, Roughness=0.62)
    lr = node(ent, "ShaderNodeValToRGB", -300, 200)
    lr.color_ramp.elements[0].position = 0.5
    lr.color_ramp.elements[1].position = 0.53
    hue = node(ent, "ShaderNodeTexNoise", -500, -100, Scale=4.0, Detail=5.0)
    hr = node(ent, "ShaderNodeValToRGB", -300, -100)
    hr.color_ramp.elements[0].color = srgb("#3f6b2e")
    hr.color_ramp.elements[1].color = srgb("#9c8a5a")
    sepz = node(ent, "ShaderNodeSeparateXYZ", -500, -350)
    ice = node(ent, "ShaderNodeMapRange", -300, -350)
    ice.inputs["From Min"].default_value = 0.972
    ice.inputs["From Max"].default_value = 0.98
    land_mix = node(ent, "ShaderNodeMix", 0, 100)
    land_mix.data_type = "RGBA"
    land_mix.inputs["A"].default_value = srgb("#0b2a5c")  # 海
    ice_mix = node(ent, "ShaderNodeMix", 200, 0)
    ice_mix.data_type = "RGBA"
    ice_mix.inputs["B"].default_value = srgb("#eef4ff")
    cloud = node(ent, "ShaderNodeTexNoise", -500, -600, Scale=5.0, Detail=12.0, Roughness=0.7)
    cl = node(ent, "ShaderNodeValToRGB", -300, -600)
    cl.color_ramp.elements[0].position = 0.56
    cl.color_ramp.elements[1].position = 0.8
    cloud_mix = node(ent, "ShaderNodeMix", 450, 0)
    cloud_mix.data_type = "RGBA"
    cloud_mix.inputs["B"].default_value = (1, 1, 1, 1)
    L = ent.links.new
    L(tc.outputs["Object"], nrm.inputs[0])
    L(nrm.outputs[0], land.inputs["Vector"])
    L(nrm.outputs[0], hue.inputs["Vector"])
    L(nrm.outputs[0], cloud.inputs["Vector"])
    L(nrm.outputs[0], sepz.inputs[0])
    L(land.outputs["Fac"], lr.inputs["Fac"])
    L(hue.outputs["Fac"], hr.inputs["Fac"])
    L(lr.outputs["Color"], land_mix.inputs["Factor"])
    L(hr.outputs["Color"], land_mix.inputs["B"])
    L(sepz.outputs["Z"], ice.inputs["Value"])
    L(ice.outputs[0], ice_mix.inputs["Factor"])
    L(land_mix.outputs["Result"], ice_mix.inputs["A"])
    L(cloud.outputs["Fac"], cl.inputs["Fac"])
    L(cl.outputs["Color"], cloud_mix.inputs["Factor"])
    L(ice_mix.outputs["Result"], cloud_mix.inputs["A"])
    L(cloud_mix.outputs["Result"], bsdf.inputs["Base Color"])
ent.links.new(bsdf.outputs[0], eo.inputs["Surface"])
earth.data.materials.append(em_)

# 大気：地球のふちが青く光る
atmo = sphere("Atmosphere", R * 1.012, 256, 128)
atmo.location = earth.location
am, ant = new_mat("M_Atmosphere")
ao = node(ant, "ShaderNodeOutputMaterial", 800, 0)
aadd = node(ant, "ShaderNodeAddShader", 600, 0)
atr = node(ant, "ShaderNodeBsdfTransparent", 400, 100)
aem = node(ant, "ShaderNodeEmission", 400, -50)
aem.inputs["Color"].default_value = srgb("#6fb6ff")
alw = node(ant, "ShaderNodeLayerWeight", 0, -100, Blend=0.3)
apw = node(ant, "ShaderNodeMath", 200, -100)
apw.operation = "POWER"
apw.inputs[1].default_value = 4.0
amul = node(ant, "ShaderNodeMath", 300, -250)
amul.operation = "MULTIPLY"
amul.inputs[1].default_value = 1.6
ant.links.new(alw.outputs["Facing"], apw.inputs[0])
ant.links.new(apw.outputs[0], amul.inputs[0])
ant.links.new(amul.outputs[0], aem.inputs["Strength"])
ant.links.new(atr.outputs[0], aadd.inputs[0])
ant.links.new(aem.outputs[0], aadd.inputs[1])
ant.links.new(aadd.outputs[0], ao.inputs["Surface"])
atmo.data.materials.append(am)

# 太陽（カメラの後ろ右から地球を照らす）
sun_data = bpy.data.lights.new("Sun", "SUN")
sun_data.energy = 4.0
sun = link(bpy.data.objects.new("Sun", sun_data))
sun.rotation_euler = Vector((-0.45, 0.5, 0.75)).to_track_quat("Z", "Y").to_euler()

# ---------- 宇宙（星） ----------
world = bpy.data.worlds.get("GumibenSpace") or bpy.data.worlds.new("GumibenSpace")
sc.world = world
try:
    world.use_nodes = True
except Exception:
    pass
wnt = world.node_tree
wnt.nodes.clear()
wo = node(wnt, "ShaderNodeOutputWorld", 800, 0)
bg = node(wnt, "ShaderNodeBackground", 600, 0)
wtc = node(wnt, "ShaderNodeTexCoord", -600, 0)
vor = node(wnt, "ShaderNodeTexVoronoi", -400, 0, Scale=420.0)
vr = node(wnt, "ShaderNodeValToRGB", -200, 0)
vr.color_ramp.elements[0].position = 0.0
vr.color_ramp.elements[0].color = (1, 1, 1, 1)
vr.color_ramp.elements[1].position = 0.06
vr.color_ramp.elements[1].color = (0, 0, 0, 1)
twk = node(wnt, "ShaderNodeTexNoise", -400, -250, Scale=900.0)  # 星の明るさのばらつき
tm = node(wnt, "ShaderNodeMath", 0, -100)
tm.operation = "MULTIPLY"
neb = node(wnt, "ShaderNodeTexNoise", -400, 300, Scale=1.5, Detail=6.0)
nr = node(wnt, "ShaderNodeValToRGB", -200, 300)
nr.color_ramp.elements[0].color = srgb("#020208")
nr.color_ramp.elements[1].color = srgb("#14102a")
wadd = node(wnt, "ShaderNodeMix", 300, 0)
wadd.data_type = "RGBA"
wadd.blend_type = "ADD"
wadd.inputs["Factor"].default_value = 1.0
L = wnt.links.new
L(wtc.outputs["Generated"], vor.inputs["Vector"])
L(wtc.outputs["Generated"], twk.inputs["Vector"])
L(wtc.outputs["Generated"], neb.inputs["Vector"])
L(vor.outputs["Distance"], vr.inputs["Fac"])
L(vr.outputs["Color"], tm.inputs[0])
L(twk.outputs["Fac"], tm.inputs[1])
L(neb.outputs["Fac"], nr.inputs["Fac"])
L(nr.outputs["Color"], wadd.inputs["A"])
L(tm.outputs[0], wadd.inputs["B"])
L(wadd.outputs["Result"], bg.inputs["Color"])
L(bg.outputs[0], wo.inputs["Surface"])

# ---------- カメラ ----------
cam_data = bpy.data.cameras.new("Camera")
cam_data.lens = LENS
cam_data.sensor_fit = "VERTICAL"
cam_data.sensor_height = 36.0
cam_data.clip_start = 0.05
cam_data.clip_end = 30000.0
cam = link(bpy.data.objects.new("Camera", cam_data))
sc.camera = cam
cam.location = (0, 0, 0)

# 四芒星・八芒星はいつもカメラのほうを向く（Damped Track は自分の Z 回転＝くるくるを残す）
for _s in (star4, star8):
    _dt = _s.constraints.new("DAMPED_TRACK")
    _dt.target = cam
    _dt.track_axis = "TRACK_Z"

# 彗星を追いかける：毎フレーム、彗星のほうへ少しずつ向く（FOLLOW）。最後は少し下を見て地球を入れる
from mathutils import Quaternion


def aim(direction, down_deg):
    q = direction.to_track_quat("-Z", "Y")
    if down_deg:
        right = q @ Vector((1, 0, 0))
        q = Quaternion(right, -math.radians(down_deg)) @ q
    return q


cam_q = None
prev_e = None
for f in range(1, END_FRAME + 1):
    h = point_at(s_at(f))
    k = 0.0 if f <= PASS_FRAME else min(1.0, (f - PASS_FRAME) / (T2 * 0.6))
    k = k * k * (3 - 2 * k)
    target = aim((h - cam.location).normalized(), END_LOOK_DOWN * k)
    a_ = FOLLOW_PASS if abs(f - PASS_FRAME) <= 10 else FOLLOW
    cam_q = target if cam_q is None else cam_q.slerp(target, a_)
    e = cam_q.to_euler("XYZ", prev_e) if prev_e else cam_q.to_euler("XYZ")
    prev_e = e
    cam.rotation_euler = e
    cam.keyframe_insert("rotation_euler", frame=f)
for fc in fcurves_of(cam):
    for kp in fc.keyframe_points:
        kp.interpolation = "LINEAR"
    if fc.array_index in (0, 2):
        # 通り過ぎるときだけ揺らす
        nm = fc.modifiers.new("NOISE")
        nm.strength = SHAKE * 2
        nm.scale = 2.0
        nm.phase = 3.0 + fc.array_index
        nm.use_restricted_range = True
        nm.frame_start = PASS_FRAME - 4
        nm.frame_end = PASS_FRAME + 14
        nm.blend_in = 3
        nm.blend_out = 9

# ---------- エンジンと仕上げ（光のにじみ） ----------
if ENGINE.upper() == "CYCLES":
    sc.render.engine = "CYCLES"
    sc.cycles.samples = 128
    sc.cycles.use_denoising = True
else:
    for name in ("BLENDER_EEVEE", "BLENDER_EEVEE_NEXT"):
        try:
            sc.render.engine = name
            break
        except Exception:
            continue
    try:
        sc.eevee.taa_render_samples = 64
    except Exception:
        pass


def set_input(n, name, value, prop=None):
    if name in n.inputs:
        try:
            n.inputs[name].default_value = value
            return
        except Exception:
            pass
    if prop and hasattr(n, prop):
        try:
            setattr(n, prop, value)
        except Exception:
            pass


def build_compositor():
    if hasattr(sc, "compositing_node_group"):  # Blender 5.0 以降
        tree = bpy.data.node_groups.new("GumibenComp", "CompositorNodeTree")
        tree.interface.new_socket("Image", in_out="OUTPUT", socket_type="NodeSocketColor")
        sc.compositing_node_group = tree
        out = tree.nodes.new("NodeGroupOutput")
        out_socket = out.inputs[0]
    else:
        sc.use_nodes = True
        tree = sc.node_tree
        tree.nodes.clear()
        out = tree.nodes.new("CompositorNodeComposite")
        out_socket = out.inputs["Image"]
    rl = tree.nodes.new("CompositorNodeRLayers")
    fog = tree.nodes.new("CompositorNodeGlare")
    set_input(fog, "Type", "Bloom", "glare_type")
    if getattr(fog, "glare_type", None) not in (None, "BLOOM"):
        try:
            fog.glare_type = "FOG_GLOW"
        except Exception:
            pass
    set_input(fog, "Threshold", 1.0, "threshold")
    set_input(fog, "Size", 0.7, "size")
    set_input(fog, "Strength", 0.6)
    st = tree.nodes.new("CompositorNodeGlare")
    set_input(st, "Type", "Streaks", "glare_type")
    try:
        if hasattr(st, "glare_type"):
            st.glare_type = "STREAKS"
    except Exception:
        pass
    set_input(st, "Threshold", 6.0, "threshold")
    set_input(st, "Streaks", 4, "streaks")
    set_input(st, "Streaks Angle", math.radians(20), "angle_offset")
    set_input(st, "Strength", 0.15)
    tree.links.new(rl.outputs["Image"], fog.inputs["Image"])
    tree.links.new(fog.outputs["Image"], st.inputs["Image"])
    tree.links.new(st.outputs["Image"], out_socket)
    rl.location, fog.location, st.location, out.location = (-500, 0), (-250, 0), (0, 0), (250, 0)


try:
    build_compositor()
except Exception as ex:  # にじみがなくても動画は作れる
    print("compositor skipped:", ex)

sc.frame_set(1)


# ---------- 書き出し ----------
def out_dir():
    d = OUTPUT_DIR
    if d.startswith("//") and not bpy.data.filepath:
        d = os.path.join(os.path.expanduser("~"), "gumiben_gacha")
    d = bpy.path.abspath(d)
    os.makedirs(d, exist_ok=True)
    return d


def setup_video(path):
    im = sc.render.image_settings
    if hasattr(im, "media_type"):
        im.media_type = "VIDEO"
    im.file_format = "FFMPEG"
    sc.render.ffmpeg.format = "MPEG4"
    sc.render.ffmpeg.codec = "H264"
    try:
        sc.render.ffmpeg.constant_rate_factor = "HIGH"
    except Exception:
        pass
    sc.render.ffmpeg.audio_codec = "NONE"
    sc.render.filepath = path


setup_video(os.path.join(out_dir(), f"star{RARITY}.mp4"))

if RENDER_ALL:
    for n in (3, 4, 5, 6):
        set_rarity(n)
        setup_video(os.path.join(out_dir(), f"star{n}.mp4"))
        bpy.ops.render.render(animation=True)
    set_rarity(RARITY)

print("グミ勉の彗星のシーンができました。カメラのビュー（テンキー0）で再生してみてください。")
