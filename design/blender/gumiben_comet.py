# グミ勉 ガチャ動画「彗星」のシーンを作るスクリプト
# 使い方：Blender の「Scripting」タブ → 新規 → これを貼る → ▶（Run Script）
#   今のシーンの中身は消して作り直します（新しいファイルで実行してください）
# 確かめた版：Blender 5.3（4.2 以降なら動くように書いています）
#
# 流れ（30fps・120フレーム＝4秒）
#   1〜60   ：成層圏のような高さで、カメラは空（宇宙）を向いている。彗星が遠くからまっすぐ向かってくる
#   60      ：カメラのすぐそば（3m）を通り過ぎる。ここが放物線の頂点
#   60〜120 ：重力で横に落ちる放物線で地球へ向かう。カメラは振り向いて追いかけ、下 2/3 が地球（北半球）
#
# よく変えるところは、すぐ下の「設定」にまとめています。
# ★の色を変える：いちばん下の RARITY を 3〜6 にして実行し直す
#   （またはシェーダーエディターで、どれかの彗星のマテリアルの中の「CometColor」グループの色を変える＝全部変わる）
# 4本まとめて書き出す：RENDER_ALL = True にして実行（時間がかかります）

import math
import os

import bmesh
import bpy
from mathutils import Euler, Matrix, Vector

# ===================== 設定 =====================
FPS = 30
PASS_FRAME = 60  # カメラのそばを通り過ぎるフレーム
END_FRAME = 120
SPEED = 80.0  # 彗星の速さ（m/秒）。向かってくる距離＝SPEED × 通り過ぎるまでの秒
PASS_OFFSET = Vector((2.4, 0.0, 1.8))  # 通り過ぎる点（カメラからの位置。右に2.4m・上に1.8m ＝ 約3m）
GRAVITY = 60.0  # 通り過ぎたあとの落ち方（m/秒²）。小さいとまっすぐ、大きいと急に落ちる
TAIL_LENGTH = 34.0  # 尾の長さ（m）
HEAD_SIZE = 1.0  # 頭の大きさ（倍）

INIT_PITCH = 10.0  # 最初のカメラの上向きの角度（度）。地球が映らない空
LENS = 24.0  # レンズ（mm）。小さいほど広角で、通り過ぎるときの迫力が出る
TURN_START = PASS_FRAME - 4  # 振り向きはじめ
TURN_END = PASS_FRAME + 26  # 振り向き終わり
EARTH_FILL = 2 / 3  # 最後の画面で地球が占める高さ（下から）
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
    if ng.name.startswith(("CometColor", "GumibenComp")):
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


# ---------- 軌道（まっすぐ → 頂点から横に落ちる放物線） ----------
T_PASS = (PASS_FRAME - 1) / FPS
DIR = Vector((0.0, -1.0, 0.0))  # 向かってくる向き（カメラの正面 +Y から手前へ）
DOWN = Vector((0.0, 0.0, -1.0))


def pos_at(t):
    """t 秒のときの頭の位置"""
    if t <= T_PASS:
        return PASS_OFFSET + DIR * (SPEED * (t - T_PASS))
    u = t - T_PASS
    return PASS_OFFSET + DIR * (SPEED * u) + DOWN * (0.5 * GRAVITY * u * u)


# 軌道のカーブ（尾をこれに沿わせる）。はじめより少し手前から
SUB = 4
t0 = -TAIL_LENGTH / SPEED - 0.2
t1 = (END_FRAME + 10) / FPS
samples = []
t = t0
while t <= t1:
    samples.append(pos_at(t))
    t += 1 / (FPS * SUB)
lengths = [0.0]
for a, b in zip(samples, samples[1:]):
    lengths.append(lengths[-1] + (b - a).length)


def arc_at(t):
    i = (t - t0) * FPS * SUB
    i0 = max(0, min(len(lengths) - 2, int(i)))
    f = i - i0
    return lengths[i0] + (lengths[i0 + 1] - lengths[i0]) * f


cu = bpy.data.curves.new("CometPath", "CURVE")
cu.dimensions = "3D"
sp = cu.splines.new("POLY")
sp.points.add(len(samples) - 1)
for p, v in zip(sp.points, samples):
    p.co = (v.x, v.y, v.z, 1.0)
path = link(bpy.data.objects.new("CometPath", cu))
path.hide_render = True

# 頭（空のオブジェクトを毎フレーム動かし、光る球を子にする）
head = link(bpy.data.objects.new("CometHead", None))
for f in range(1, END_FRAME + 1):
    head.location = pos_at((f - 1) / FPS)
    head.keyframe_insert("location", frame=f)
for fc in fcurves_of(head):
    for k in fc.keyframe_points:
        k.interpolation = "LINEAR"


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
    ob = link(bpy.data.objects.new(name, me))
    mod = ob.modifiers.new("Path", "CURVE")
    mod.object = path
    mod.deform_axis = "POS_X"
    # 頭の位置（軌道の長さ）で動かす＝カーブに沿って進む
    for f in range(1, END_FRAME + 1):
        ob.location = (arc_at((f - 1) / FPS), 0, 0)
        ob.keyframe_insert("location", index=0, frame=f)
    for fc in fcurves_of(ob):
        for k in fc.keyframe_points:
            k.interpolation = "LINEAR"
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
tail1.data.materials.append(tail_material("M_Tail", 3.2, 0.35, 0.03, 0.5, 1.2))
tail2 = tail_mesh("CometTailCore", TAIL_LENGTH * 0.7, 0.22 * HEAD_SIZE, 0.45 * HEAD_SIZE)
tail2.data.materials.append(tail_material("M_TailCore", 5.0, 0.2, 0.05, 0.8, 1.0))
tail3 = tail_mesh("CometTailWide", TAIL_LENGTH * 1.25, 0.8 * HEAD_SIZE, 2.0 * HEAD_SIZE)
tail3.data.materials.append(tail_material("M_TailWide", 1.4, 0.6, 0.02, 0.0, 1.8))

# ---------- 火花（本物のパーティクル。カメラの近くを流れる） ----------
spark = sphere("SparkShape", 0.07, 6, 4)
spark.location = (0, 0, -5000)  # 見えないところへ
spark.hide_render = False
sm, snt = new_mat("M_Spark")
_o = node(snt, "ShaderNodeOutputMaterial", 700, 0)
_e = node(snt, "ShaderNodeEmission", 400, 0)
_pi = node(snt, "ShaderNodeParticleInfo", -200, -150)
_d = node(snt, "ShaderNodeMath", 0, -150)
_d.operation = "DIVIDE"
_f = node(snt, "ShaderNodeMath", 200, -150)
_f.operation = "SUBTRACT"
_f.inputs[0].default_value = 1.0
_s = node(snt, "ShaderNodeMath", 300, -300)
_s.operation = "MULTIPLY"
_s.inputs[1].default_value = 10.0
_c = color_node(snt, 150, 100)
snt.links.new(_pi.outputs["Age"], _d.inputs[0])
snt.links.new(_pi.outputs["Lifetime"], _d.inputs[1])
snt.links.new(_d.outputs[0], _f.inputs[1])
snt.links.new(_f.outputs[0], _s.inputs[0])
snt.links.new(_s.outputs[0], _e.inputs["Strength"])
snt.links.new(_c.outputs["Light"], _e.inputs["Color"])
snt.links.new(_e.outputs[0], _o.inputs["Surface"])
spark.data.materials.append(sm)

emitter = parent_to_head(sphere("SparkEmitter", 0.8 * HEAD_SIZE, 8, 6))
emitter.show_instancer_for_render = False
emitter.display_type = "WIRE"
emitter.modifiers.new("Sparks", "PARTICLE_SYSTEM")
ps = emitter.particle_systems[0].settings
ps.count = 2600
ps.frame_start = 1
ps.frame_end = END_FRAME
ps.lifetime = 22
ps.lifetime_random = 0.6
ps.emit_from = "VOLUME"
ps.physics_type = "NEWTON"
ps.normal_factor = 2.5
ps.factor_random = 3.0
ps.object_factor = 0.08  # 彗星の速さを少しだけ受け継ぐ＝後ろに取り残される
ps.effector_weights.gravity = 0.0
ps.render_type = "OBJECT"
ps.instance_object = spark
ps.particle_size = 1.0
ps.size_random = 0.7
ps.display_method = "DOT"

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

# 最後の向き：地球のふち（地平線）が上から 1-EARTH_FILL のところに来る下向きの角度
vfov_half = math.atan(18.0 / LENS)
dip = math.acos(R / (R + ALTITUDE))
y_target = 1 - 2 * (1 - EARTH_FILL)  # 画面の縦（-1 下〜1 上）でのふちの位置
final_pitch = -dip - math.atan(math.tan(vfov_half) * y_target)


def cam_rot(pitch_deg_or_rad, yaw_deg, rad=False):
    p = pitch_deg_or_rad if rad else math.radians(pitch_deg_or_rad)
    return Euler((math.pi / 2 + p, 0, math.radians(yaw_deg)))


keys = [
    (1, cam_rot(INIT_PITCH, 0)),
    (TURN_START, cam_rot(INIT_PITCH - 2, 0)),
    (TURN_END, cam_rot(final_pitch, -180, rad=True)),
    (END_FRAME, cam_rot(final_pitch - math.radians(1.5), -181, rad=True)),
]
for f, rot in keys:
    cam.rotation_euler = rot
    cam.keyframe_insert("rotation_euler", frame=f)
for fc in fcurves_of(cam):
    for k in fc.keyframe_points:
        k.interpolation = "BEZIER"
        k.easing = "AUTO"
    if fc.array_index in (0, 2):
        # 通り過ぎるときだけ揺らす
        nm = fc.modifiers.new("NOISE")
        nm.strength = SHAKE * 2
        nm.scale = 2.0
        nm.phase = 3.0 + fc.array_index
        nm.use_restricted_range = True
        nm.frame_start = PASS_FRAME - 6
        nm.frame_end = PASS_FRAME + 16
        nm.blend_in = 5
        nm.blend_out = 10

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
