"""Unit tests for pure-Python mover model repair math."""

from pathlib import Path

from weights import (
    audit_glb_file,
    box_project_uv,
    classify_sprig_leg_vertex,
    expand_nyx_wing_vertices,
    is_sprig_stray_hip_badge,
)


def test_box_project_uv_clamps_to_unit_square():
    uv_x = box_project_uv((0.5, 0.25, 0.75), (1.0, 0.0, 0.0), (0.0, 0.0, 0.0), (1.0, 1.0, 1.0))
    uv_y = box_project_uv((0.2, 0.9, 0.4), (0.0, -1.0, 0.0), (0.0, 0.0, 0.0), (1.0, 1.0, 1.0))
    uv_z = box_project_uv((0.3, 0.6, 0.1), (0.0, 0.0, 1.0), (0.0, 0.0, 0.0), (1.0, 1.0, 1.0))
    assert uv_x == (0.25, 0.75)
    assert uv_y == (0.2, 0.4)
    assert uv_z == (0.3, 0.6)


def test_expand_nyx_wing_captures_hanging_tip_and_skips_backpack():
    coords = [
        (0.50, 0.0, 0.60),   # 0: seed right wing
        (0.42, 0.0, 0.20),   # 1: hanging wing tip wrongly on Torso
        (0.36, 0.0, 0.78),   # 2: upper shoulder hinge
        (0.36, 0.40, 0.45),  # 3: backpack vertex (y > 0.22)
        (-0.50, 0.0, 0.55),  # 4: seed left wing
        (-0.35, -0.10, 0.15),# 5: hanging left wing tip
    ]
    edges = [(0, 1), (0, 2), (0, 3), (4, 5)]
    seeds = {0: ("WingArm_R", 1.0), 4: ("WingArm_L", 1.0)}
    weights = expand_nyx_wing_vertices(coords, edges, seeds)

    assert weights[0] == {"WingArm_R": 1.0}
    assert weights[1] == {"WingArm_R": 1.0}
    assert "WingArm_R" in weights[2] and "Torso" in weights[2]
    assert abs(sum(weights[2].values()) - 1.0) < 1e-3
    assert 3 not in weights  # backpack untouched
    assert weights[4] == {"WingArm_L": 1.0}
    assert weights[5] == {"WingArm_L": 1.0}


def test_sprig_stray_hip_badge_detection():
    assert is_sprig_stray_hip_badge((0.288, 0.041, 0.408), (0.342, 0.100, 0.471), 78)
    assert not is_sprig_stray_hip_badge((0.190, -0.115, 0.465), (0.412, 0.108, 0.705), 1140)


def test_classify_sprig_leg_vertex_symmetry():
    assert classify_sprig_leg_vertex(-0.15, 0.20) == {"Leg_L": 1.0}
    assert classify_sprig_leg_vertex(0.15, 0.20) == {"Leg_R": 1.0}
    assert classify_sprig_leg_vertex(0.0, 0.20) == {"Torso": 1.0}
    assert classify_sprig_leg_vertex(-0.15, 0.39) == {"Torso": 1.0}
    blend = classify_sprig_leg_vertex(0.15, 0.345)
    assert "Leg_R" in blend and "Torso" in blend
    assert abs(sum(blend.values()) - 1.0) < 1e-3


def test_audit_glb_detects_missing_uv_on_existing_or_passes_clean():
    cosmo = Path(__file__).resolve().parents[2] / "client/public/models/movers/cosmo.glb"
    if cosmo.exists():
        res = audit_glb_file(cosmo)
        assert res["ok"], res["issues"]
        assert res["has_uv"]
