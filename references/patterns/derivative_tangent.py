"""金标样板：导数的几何意义（割线 → 切线）

演示 manim-direction.md 的全部导演法则：
- 节拍：setup → question(留白) → develop(极限趋近) → payoff(公式接力+强调) → hold(≥1s 定格)
- 缓动：入场 running_start / 趋近 lingering / 退场 rush_into / 变形 smooth
- 色彩绑定：曲线 TEAL_C、动点与 h 珊瑚红、切点与结果金色（公式用 color=/set_color，禁 \textcolor）
- 连续性：ReplacementTransform 让割线"变成"切线，而不是淡出淡入
- 零 shimmer：定格前 clear_updaters 清场

API 全部取自 manim-card 技能已验证模板（06-secant-tangent.py）的写法。
"""

from manim import *
import numpy as np



class DerivativeTangent(Scene):
    def construct(self):
        # ---------- 舞台 ----------
        ax = Axes(
            x_range=[-0.5, 3, 1],
            y_range=[-0.5, 5, 1],
            x_length=6.0,
            y_length=4.6,
            tips=False,
            axis_config={"color": GRAY_D},
        )
        ax.shift(LEFT * 3.4 + DOWN * 0.4)
        label_x = Text("x", font_size=30, color=GRAY_D).move_to(ax.c2p(3.15, -0.35))
        label_y = Text("y", font_size=30, color=GRAY_D).move_to(ax.c2p(-0.35, 5.25))
        graph = ax.plot(lambda x: x ** 2, x_range=[0.1, 2.3], color=TEAL_C, stroke_width=4)

        x0 = 1.0
        h = ValueTracker(1.0)

        def pos_p():
            return ax.c2p(x0, x0 ** 2, 0)

        def pos_q():
            x = x0 + h.get_value()
            return ax.c2p(x, x ** 2, 0)

        def pos_m():
            x = x0 + h.get_value()
            return ax.c2p(x, x0 ** 2, 0)

        secant = Line(pos_p(), pos_q(), color=RED_C, stroke_width=3)
        secant.add_updater(lambda m: m.put_start_and_end_on(pos_p(), pos_q()))
        dot_p = Dot(pos_p(), color=GOLD_C, radius=0.08)
        dot_q = Dot(pos_q(), color=RED_C, radius=0.08)
        dot_q.add_updater(lambda m: m.move_to(pos_q()))
        seg_dx = DashedLine(pos_p(), pos_m(), color=GRAY_B, stroke_width=2)
        seg_dx.add_updater(lambda m: m.put_start_and_end_on(pos_p(), pos_m()))
        seg_dy = DashedLine(pos_m(), pos_q(), color=GRAY_B, stroke_width=2)
        seg_dy.add_updater(lambda m: m.put_start_and_end_on(pos_m(), pos_q()))
        dx_label = MathTex(r"h", font_size=36, color=RED_C)
        dx_label.add_updater(lambda m: m.move_to((pos_p() + pos_m()) / 2 + DOWN * 0.3))
        dy_label = MathTex(r"\Delta y", font_size=36, color=GRAY_A)
        dy_label.add_updater(lambda m: m.move_to((pos_m() + pos_q()) / 2 + RIGHT * 0.42))

        # 公式锚在几何右侧，符号与几何同色
        eq = MathTex(r"\frac{f(1+h)-f(1)}{h}", font_size=44, color=WHITE).move_to([3.6, 1.0, 0])
        caption = MathTex(r"h\to 0\ ?", font_size=40, color=RED_C).move_to([3.6, 0.0, 0])
        result = MathTex(r"f'(1)=2", font_size=46, color=GOLD_C).move_to([3.6, 1.0, 0])
        tangent = Line(
            ax.c2p(0.15, 2 * 0.15 - 1, 0),
            ax.c2p(2.5, 2 * 2.5 - 1, 0),
            color=GOLD_C,
            stroke_width=3.5,
        )
        tangent_label = Text("切线", font_size=24, color=GOLD_C).move_to(ax.c2p(2.55, 4.35))
        p_label = MathTex(r"x_0=1", font_size=30, color=GOLD_C).move_to(pos_p() + DOWN * 0.45 + LEFT * 0.1)

        # ---------- Beat 1 · setup：分批入场，建舞台 ----------
        self.play(
            LaggedStart(Create(ax), Create(graph), lag_ratio=0.4),
            run_time=1.8,
            rate_func=smooth,
        )
        self.play(Write(label_x), Write(label_y), run_time=0.6, rate_func=smooth)
        self.wait(0.4)

        # ---------- Beat 2 · question：主角登场，留白让观众读 ----------
        self.play(
            FadeIn(dot_p, shift=UP * 0.15),
            FadeIn(dot_q, shift=UP * 0.15),
            Write(p_label),
            run_time=0.8,
            rate_func=running_start,
        )
        self.play(Create(secant), run_time=0.8, rate_func=smooth)
        self.play(
            LaggedStart(Create(seg_dx), Create(seg_dy), Write(dx_label), Write(dy_label), lag_ratio=0.25),
            run_time=1.0,
            rate_func=smooth,
        )
        self.play(Write(eq), run_time=1.0, rate_func=smooth)
        self.play(Write(caption), run_time=0.5, rate_func=smooth)
        self.wait(1.2)  # question-hold：h→0 会发生什么？

        # ---------- Beat 3 · develop：极限趋近，末端减速 ----------
        self.play(h.animate.set_value(0.06), run_time=3.0, rate_func=lingering)
        self.wait(0.5)

        # ---------- Beat 4 · payoff：清场 → 割线变切线 → 公式接力 → 强调 ----------
        for m in (secant, dot_q, seg_dx, seg_dy, dx_label, dy_label):
            m.clear_updaters()
        self.play(
            FadeOut(seg_dx), FadeOut(seg_dy), FadeOut(dx_label), FadeOut(dy_label),
            FadeOut(dot_q), FadeOut(caption),
            run_time=0.6,
            rate_func=rush_into,
        )
        self.play(ReplacementTransform(secant, tangent), run_time=1.2, rate_func=smooth)
        self.play(Write(tangent_label), run_time=0.5, rate_func=smooth)
        self.play(FadeTransform(eq, result), run_time=1.0, rate_func=smooth)
        self.play(Flash(result, color=GOLD_C), run_time=0.8)

        # ---------- Beat 5 · hold：真静止定格 ----------
        self.wait(1.5)