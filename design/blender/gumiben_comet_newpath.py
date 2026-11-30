# グミ勉の彗星：軌道を自分で作ったベジエカーブに付けかえる
# 使い方：ベジエカーブを作る（遠いほうが「はじめ」になる向きで）→ 名前を下の PATH に入れる → 実行
#   カーブを直したら、もう一度実行する（長さの計算をやり直す）
# しくみ：尾3本と「CometAnchor」（点1つだけのメッシュ）に同じカーブモディファイアーを付け、
#   X の位置＝カーブの上で進んだ長さ を同じキーで動かす。頭（CometHead）は CometAnchor の点の子なので、
#   頭・光・火花の出るところが、尾の先とぴったり同じところを進む。
import bpy
from mathutils import Matrix

PATH = "BezierCurve"  # 新しいカーブの名前
START, END = 1, 120  # 頭がカーブのはじめ → 終わりまで進むフレーム（この間は同じ速さ）
MOVERS = ("CometAnchor", "CometTail", "CometTailCore", "CometTailWide")

sc = bpy.context.scene
path = bpy.data.objects[PATH]
path.data.use_path = False  # 子にしたものを勝手に動かさない（カーブモディファイアーには要らない）
length = path.data.splines[0].calc_length()


def fcurves(ob):
    ad = ob.animation_data
    if not ad or not ad.action:
        return []
    try:
        return list(ad.action.fcurves)
    except Exception:
        from bpy_extras import anim_utils

        return list(anim_utils.action_get_channelbag_for_slot(ad.action, ad.action_slot).fcurves)


# 頭の位置を決める点（なければ作る）
anchor = bpy.data.objects.get("CometAnchor")
if not anchor:
    me = bpy.data.meshes.new("CometAnchor")
    me.from_pydata([(0, 0, 0)], [], [])
    anchor = bpy.data.objects.new("CometAnchor", me)
    sc.collection.objects.link(anchor)
    anchor.modifiers.new("Path", "CURVE")
    anchor.hide_render = True

# 尾と点：カーブを替えて、カーブと同じ向き・大きさのまま、カーブの X の向きに「進んだ長さ」だけ動かす
for name in MOVERS:
    ob = bpy.data.objects.get(name)
    if not ob:
        continue
    ob.animation_data_clear()
    ob.parent = None
    mod = ob.modifiers["Path"]
    mod.object = path
    mod.deform_axis = "POS_X"
    for f, x in ((START, 0.0), (END, length)):
        ob.matrix_world = path.matrix_world @ Matrix.Translation((x, 0, 0))
        ob.keyframe_insert("location", frame=f)
        ob.keyframe_insert("rotation_euler", frame=f)
        ob.keyframe_insert("scale", frame=f)
    for fc in fcurves(ob):
        for k in fc.keyframe_points:
            k.interpolation = "LINEAR"

# 頭：毎フレームの位置のキーを消して、点の子にする
head = bpy.data.objects["CometHead"]
head.animation_data_clear()
for c in list(head.constraints):
    head.constraints.remove(c)
head.parent = anchor
head.parent_type = "VERTEX"
head.parent_vertices[0] = 0
head.matrix_parent_inverse = Matrix.Identity(4)
head.location = (0, 0, 0)

# 古い軌道（頂点の多い CometPath）は使わないので隠す（消してもいい）
old = bpy.data.objects.get("CometPath")
if old and old != path:
    old.hide_viewport = True
    old.hide_render = True

sc.frame_set(sc.frame_current)
print(f"軌道を {PATH} に付けかえました（長さ {length:.1f}）")
