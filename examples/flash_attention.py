"""FlashAttention 分块扫描（tile loop）

导演规范 §6a 的块运动范式：
- K/V 块从 HBM 高亮 → 沿弧线飞入 SRAM 槽位，循环索引 j 做成贴在块角上的小徽章；
- Q 块常驻 SRAM（S 网格左侧），徽章 i=0；S 得分块逐格点亮（金色），O 块随 j 累加变亮；
- 扫描高亮带罩住 HBM 当前 K/V 块，随 j 推进；payoff：O 写回 HBM（沿底部弧线飞回）；
- 解释只有两条就近公式：S=QK^T 贴 S 网格下方、O←O+PV 贴 O 块下方，无远处文字面板。
色彩绑定：Q=TEAL_C / K=PURPLE_B / V=GREEN_C / S,O=GOLD_C。
实测本引擎 LaTeX 颜色命令（\\textcolor / \\color）会整条公式画空——公式拆成多段
MathTex、用引擎层 color= 参数逐段着色，各段 move_to 绝对坐标手排。
块内字母与徽章用 Text（同步几何，可安全入组移动）。
"""

from manim import *
import numpy as np

# ---- 布局常量 ----
K_X, V_X = -5.5, -3.9
BLOCK_YS = [1.3, -0.15, -1.6]
K_SLOT = np.array([2.3, 1.5, 0.0])
V_SLOT = np.array([4.0, 1.5, 0.0])
Q_POS = np.array([0.45, -0.85, 0.0])
O_POS = np.array([4.7, -0.85, 0.0])
GRID_C = np.array([2.0, -0.85, 0.0])
CELL, PITCH = 0.4, 0.46
HBM_O = np.array([-4.7, -2.6, 0.0])
EQ_Y = -2.35


def badge(text, color):
    bg = RoundedRectangle(width=0.66, height=0.36, corner_radius=0.1)
    bg.set_fill(BLACK, opacity=0.9).set_stroke(color, width=1.5)
    t = Text(text, font_size=26, color=WHITE)
    t.move_to(bg.get_center())
    return VGroup(bg, t)


def fly_block(letter, color, j, badge_corner):
    """HBM 里起飞的工作块：实心块 + 字母 + 贴在块角上的 j 徽章（全 Text，几何同步）"""
    rect = Rectangle(width=1.1, height=1.2)
    rect.set_fill(color, opacity=0.85).set_stroke(color, width=2)
    lab = Text(letter, font_size=36, color=WHITE)
    bd = badge("j=%d" % j, color)
    bd.move_to(np.array(badge_corner))
    return VGroup(rect, lab, bd)


class FlashAttentionTiles(Scene):
    def construct(self):
        # ---------- HBM 侧 ----------
        hbm_frame = Rectangle(width=3.4, height=5.6).set_stroke(GRAY_D, width=2, opacity=0.9)
        hbm_frame.move_to([-4.7, -0.2, 0])
        hbm_label = Text("HBM", font_size=32, color=GRAY_A).move_to([-4.7, 3.15, 0])
        k_label = Text("K", font_size=32, color=PURPLE_B).move_to([K_X, 2.3, 0])
        v_label = Text("V", font_size=32, color=GREEN_C).move_to([V_X, 2.3, 0])

        k_rects, v_rects = [], []
        for y in BLOCK_YS:
            kr = Rectangle(width=1.1, height=1.2)
            kr.set_fill(PURPLE_B, opacity=0.15).set_stroke(PURPLE_B, width=2)
            kr.move_to([K_X, y, 0])
            k_rects.append(kr)
            vr = Rectangle(width=1.1, height=1.2)
            vr.set_fill(GREEN_C, opacity=0.15).set_stroke(GREEN_C, width=2)
            vr.move_to([V_X, y, 0])
            v_rects.append(vr)
        k_col = VGroup(*k_rects)
        v_col = VGroup(*v_rects)

        # 扫描高亮带（半透明色带罩住当前块）
        k_band = Rectangle(width=1.34, height=1.44)
        k_band.set_fill(PURPLE_B, opacity=0.3).set_stroke(width=0)
        k_band.move_to([K_X, BLOCK_YS[0], 0])
        v_band = Rectangle(width=1.34, height=1.44)
        v_band.set_fill(GREEN_C, opacity=0.3).set_stroke(width=0)
        v_band.move_to([V_X, BLOCK_YS[0], 0])

        # HBM 里的 O 写回槽
        o_slot_hbm = Rectangle(width=2.5, height=0.55)
        o_slot_hbm.set_stroke(GOLD_C, width=1.5, opacity=0.7).set_fill(opacity=0)
        o_slot_hbm.move_to(HBM_O)
        o_hbm_label = Text("O", font_size=30, color=GOLD_C).move_to([-5.75, -2.6, 0])
        writeback_label = Text("写回", font_size=30, color=GOLD_C).move_to([-4.7, -3.35, 0])

        # ---------- SRAM 侧 ----------
        sram_frame = Rectangle(width=7.0, height=5.6).set_stroke(GRAY_D, width=2, opacity=0.9)
        sram_frame.move_to([3.1, -0.2, 0])
        sram_label = Text("SRAM", font_size=32, color=GRAY_A).move_to([3.1, 3.15, 0])

        q_rect = Rectangle(width=1.1, height=1.2)
        q_rect.set_fill(TEAL_C, opacity=0.25).set_stroke(TEAL_C, width=2.5)
        q_letter = Text("Q", font_size=36, color=TEAL_C)
        q_badge = badge("i=0", TEAL_C)
        q_badge.move_to(np.array([-0.42, 0.5, 0.0]))
        q_group = VGroup(q_rect, q_letter, q_badge)
        q_group.move_to(Q_POS)

        k_slot = Rectangle(width=1.1, height=1.2)
        k_slot.set_stroke(PURPLE_B, width=1.5, opacity=0.55).set_fill(opacity=0)
        k_slot.move_to(K_SLOT)
        v_slot = Rectangle(width=1.1, height=1.2)
        v_slot.set_stroke(GREEN_C, width=1.5, opacity=0.55).set_fill(opacity=0)
        v_slot.move_to(V_SLOT)

        # S 得分网格（4x4，逐格点亮）
        cells = []
        for r in range(4):
            for c in range(4):
                sq = Square(side_length=CELL)
                sq.set_fill(GRAY_E, opacity=0.3).set_stroke(GRAY_D, width=1)
                sq.move_to(GRID_C + np.array([(c - 1.5) * PITCH, (1.5 - r) * PITCH, 0]))
                cells.append(sq)
        s_grid = VGroup(*cells)

        o_rect = Rectangle(width=1.3, height=1.3)
        o_rect.set_fill(GOLD_C, opacity=0.1).set_stroke(GOLD_C, width=2.5)
        o_rect.move_to(O_POS)
        o_letter = Text("O", font_size=36, color=GOLD_C).move_to(O_POS)

        arr_qs = Arrow([2.0, 0.72, 0], [2.0, 0.14, 0], buff=0, color=GRAY_D, stroke_width=2, tip_length=0.14)
        arr_vo = Arrow([4.1, 0.75, 0], [4.6, -0.1, 0], buff=0, color=GRAY_D, stroke_width=2, tip_length=0.14)
        arr_so = Arrow([3.05, -0.85, 0], [3.9, -0.85, 0], buff=0, color=GRAY_D, stroke_width=2, tip_length=0.14)

        # 就近公式：拆段着色（引擎 color=），各段绝对坐标手排，符号与几何同色
        s_parts = [
            MathTex(r"S =", font_size=42, color=GOLD_C).move_to([1.5, EQ_Y, 0]),
            MathTex(r"Q", font_size=42, color=TEAL_C).move_to([2.1, EQ_Y, 0]),
            MathTex(r"K^T", font_size=42, color=PURPLE_B).move_to([2.7, EQ_Y, 0]),
        ]
        o_parts = [
            MathTex(r"O", font_size=42, color=GOLD_C).move_to([3.55, EQ_Y, 0]),
            MathTex(r"\leftarrow", font_size=42, color=GRAY_A).move_to([4.0, EQ_Y, 0]),
            MathTex(r"O", font_size=42, color=GOLD_C).move_to([4.5, EQ_Y, 0]),
            MathTex(r"+ P", font_size=42, color=GRAY_A).move_to([5.05, EQ_Y, 0]),
            MathTex(r"V", font_size=42, color=GREEN_C).move_to([5.65, EQ_Y, 0]),
        ]

        # 飞入路径：弧顶绝对高度 3.0，越过中间空隙落进 SRAM 槽（不压标签/公式）
        def flight(src, dst):
            return CubicBezier(
                src,
                np.array([src[0] + 2.2, 3.0, 0]),
                np.array([dst[0] - 2.2, 3.0, 0]),
                dst,
            )

        # ---------- Beat 1 · setup ----------
        self.play(
            LaggedStart(
                Create(hbm_frame), Create(k_col), Create(v_col),
                Write(hbm_label), Write(k_label), Write(v_label),
                lag_ratio=0.18,
            ),
            run_time=1.6, rate_func=smooth,
        )
        self.play(
            LaggedStart(
                Create(sram_frame), Write(sram_label), FadeIn(q_group),
                Create(k_slot), Create(v_slot), Create(o_rect), Write(o_letter),
                Create(s_grid), Create(arr_qs), Create(arr_vo), Create(arr_so),
                FadeIn(k_band), FadeIn(v_band), Create(o_slot_hbm), Write(o_hbm_label),
                lag_ratio=0.1,
            ),
            run_time=2.0, rate_func=smooth,
        )
        self.wait(0.4)

        # ---------- Beat 2 · j=0：块飞入 → S 点亮 → O 累加 ----------
        k0 = fly_block("K", PURPLE_B, 0, [-0.42, -0.5, 0]).move_to([K_X, BLOCK_YS[0], 0])
        v0 = fly_block("V", GREEN_C, 0, [0.42, 0.5, 0]).move_to([V_X, BLOCK_YS[0], 0])
        self.add(k0, v0)
        self.play(
            LaggedStart(
                MoveAlongPath(k0, flight(k0.get_center(), K_SLOT)),
                MoveAlongPath(v0, flight(v0.get_center(), V_SLOT)),
                lag_ratio=0.35,
            ),
            run_time=1.3, rate_func=running_start,
        )
        self.play(
            LaggedStart(*[c.animate.set_fill(GOLD_C, opacity=0.9) for c in cells], lag_ratio=0.05),
            *[Write(p) for p in s_parts],
            run_time=1.1, rate_func=smooth,
        )
        self.play(o_rect.animate.set_fill(GOLD_C, opacity=0.35), *[Write(p) for p in o_parts], run_time=0.7, rate_func=smooth)
        self.wait(0.4)

        # ---------- Beat 3 · j=1：旧块退场，高亮带推进 ----------
        self.play(
            FadeOut(k0), FadeOut(v0),
            *[c.animate.set_fill(GRAY_E, opacity=0.3) for c in cells],
            run_time=0.4, rate_func=rush_into,
        )
        self.play(
            k_band.animate.move_to([K_X, BLOCK_YS[1], 0]),
            v_band.animate.move_to([V_X, BLOCK_YS[1], 0]),
            run_time=0.35, rate_func=smooth,
        )
        k1 = fly_block("K", PURPLE_B, 1, [-0.42, -0.5, 0]).move_to([K_X, BLOCK_YS[1], 0])
        v1 = fly_block("V", GREEN_C, 1, [0.42, 0.5, 0]).move_to([V_X, BLOCK_YS[1], 0])
        self.add(k1, v1)
        self.play(
            LaggedStart(
                MoveAlongPath(k1, flight(k1.get_center(), K_SLOT)),
                MoveAlongPath(v1, flight(v1.get_center(), V_SLOT)),
                lag_ratio=0.35,
            ),
            run_time=1.2, rate_func=running_start,
        )
        self.play(
            LaggedStart(*[c.animate.set_fill(GOLD_C, opacity=0.9) for c in cells], lag_ratio=0.05),
            run_time=0.9, rate_func=smooth,
        )
        self.play(o_rect.animate.set_fill(GOLD_C, opacity=0.6), Flash(o_rect, color=GOLD_C), run_time=0.6, rate_func=smooth)
        self.wait(0.3)

        # ---------- Beat 4 · j=2：压缩节奏，循环收尾 ----------
        self.play(
            FadeOut(k1), FadeOut(v1),
            *[c.animate.set_fill(GRAY_E, opacity=0.3) for c in cells],
            k_band.animate.move_to([K_X, BLOCK_YS[2], 0]),
            v_band.animate.move_to([V_X, BLOCK_YS[2], 0]),
            run_time=0.45, rate_func=smooth,
        )
        k2 = fly_block("K", PURPLE_B, 2, [-0.42, -0.5, 0]).move_to([K_X, BLOCK_YS[2], 0])
        v2 = fly_block("V", GREEN_C, 2, [0.42, 0.5, 0]).move_to([V_X, BLOCK_YS[2], 0])
        self.add(k2, v2)
        self.play(
            LaggedStart(
                MoveAlongPath(k2, flight(k2.get_center(), K_SLOT)),
                MoveAlongPath(v2, flight(v2.get_center(), V_SLOT)),
                *[c.animate.set_fill(GOLD_C, opacity=0.9) for c in cells],
                lag_ratio=0.06,
            ),
            run_time=1.5, rate_func=smooth,
        )
        self.play(o_rect.animate.set_fill(GOLD_C, opacity=0.9), o_letter.animate.set_color(BLACK), run_time=0.5, rate_func=smooth)
        self.wait(0.3)

        # ---------- Beat 5 · payoff：O 写回 HBM ----------
        self.play(FadeOut(k_band), FadeOut(v_band), Flash(o_rect, color=GOLD_C), run_time=0.6, rate_func=smooth)
        mini_o = Rectangle(width=0.9, height=0.45)
        mini_o.set_fill(GOLD_C, opacity=0.9).set_stroke(GOLD_C, width=1.5)
        mini_o.move_to(O_POS + np.array([0, -0.75, 0]))
        self.add(mini_o)
        back_path = CubicBezier(
            O_POS + np.array([0, -0.75, 0]),
            np.array([2.2, -3.45, 0]),
            np.array([-2.2, -3.45, 0]),
            HBM_O,
        )
        self.play(MoveAlongPath(mini_o, back_path), Write(writeback_label), run_time=1.2, rate_func=running_start)

        # ---------- hold：真静止定格（全程无 updater） ----------
        self.wait(1.6)