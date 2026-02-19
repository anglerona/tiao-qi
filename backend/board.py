from __future__ import annotations

import math
from typing import Dict, List, Set, Tuple

Ax = Tuple[int, int]
Cube = Tuple[int, int, int]


DIRS: List[Ax] = [(1, 0), (1, -1), (0, -1), (-1, 0), (-1, 1), (0, 1)]


def add(a: Ax, b: Ax) -> Ax:
    return (a[0] + b[0], a[1] + b[1])


def axial_to_cube(a: Ax) -> Cube:
    q, r = a
    x = q
    z = r
    y = -x - z
    return (x, y, z)


def cube_to_axial(c: Cube) -> Ax:
    x, y, z = c
    return (x, z)


def cube_dist(c: Cube) -> int:
    x, y, z = c
    return max(abs(x), abs(y), abs(z))


def rot60(c: Cube) -> Cube:
    x, y, z = c
    return (-z, -x, -y)


def rot_n(c: Cube, n: int) -> Cube:
    out = c
    for _ in range(n % 6):
        out = rot60(out)
    return out


def generate_star_board_axial() -> Set[Ax]:
    nodes: Set[Ax] = set()

    for x in range(-4, 5):
        for y in range(-4, 5):
            z = -x - y
            c = (x, y, z)
            if cube_dist(c) <= 4:
                nodes.add(cube_to_axial(c))

    base_arm: Set[Cube] = set()
    for x in range(5, 9):
        for y in range(-4, 0):
            z = -x - y
            if -4 <= z <= -1:
                base_arm.add((x, y, z))

    for n in range(6):
        for c in base_arm:
            nodes.add(cube_to_axial(rot_n(c, n)))

    return nodes


def generate_star_board() -> Tuple[List[Ax], Dict[Ax, List[Ax]]]:
    nodes = generate_star_board_axial()
    nodes_list = sorted(nodes)
    node_set = set(nodes_list)

    neighbors: Dict[Ax, List[Ax]] = {}
    for a in nodes_list:
        neighbors[a] = [add(a, d) for d in DIRS if add(a, d) in node_set]

    return nodes_list, neighbors


NODES_AX, NEIGHBORS_AX = generate_star_board()
assert len(NODES_AX) == 121, f"Expected 121 nodes, got {len(NODES_AX)}"

ID_OF: Dict[Ax, int] = {pos: i for i, pos in enumerate(NODES_AX)}
POS_OF: Dict[int, Ax] = {i: pos for pos, i in ID_OF.items()}

NEIGHBORS_ID: Dict[int, List[int]] = {
    ID_OF[p]: [ID_OF[n] for n in NEIGHBORS_AX[p]] for p in NODES_AX
}


def arm_cells_x(sign: int) -> List[Ax]:
    out: List[Ax] = []

    for x0 in range(5, 9):
        x = sign * x0
        for y0 in range(-4, 0):
            y = sign * y0
            z = -x - y
            if sign == 1:
                ok = (-4 <= z <= -1)
            else:
                ok = (1 <= z <= 4)
            if ok:
                out.append(cube_to_axial((x, y, z)))

    return out

HOME_A_AX = arm_cells_x(+1)
HOME_B_AX = arm_cells_x(-1)

HOME_A_ID = [ID_OF[p] for p in HOME_A_AX]
HOME_B_ID = [ID_OF[p] for p in HOME_B_AX]
GOAL_A_ID = HOME_B_ID
GOAL_B_ID = HOME_A_ID


def axial_to_pixel(pos: Ax, size: float) -> Tuple[float, float]:
    q, r = pos
    x = size * (1.5 * q)
    y = size * (math.sqrt(3) * (r + q / 2.0))
    return (x, y)


def get_board_render_data(size: float = 18.0, padding: float = 28.0):
    pts = []
    for node_id, ax in POS_OF.items():
        x, y = axial_to_pixel(ax, size=size)
        pts.append((node_id, ax[0], ax[1], x, y))

    xs = [p[3] for p in pts]
    ys = [p[4] for p in pts]
    min_x, max_x = min(xs), max(xs)
    min_y, max_y = min(ys), max(ys)

    nodes = []
    for node_id, q, r, x, y in pts:
        nodes.append(
            {"id": node_id, "q": q, "r": r, "x": x - min_x + padding, "y": y - min_y + padding}
        )

    width = (max_x - min_x) + 2 * padding
    height = (max_y - min_y) + 2 * padding

    return {
        "nodes": nodes,
        "neighbors": NEIGHBORS_ID,
        "homeA": HOME_A_ID,
        "homeB": HOME_B_ID,
        "goalA": GOAL_A_ID,
        "goalB": GOAL_B_ID,
        "viewBox": {"minX": 0, "minY": 0, "width": width, "height": height},
        "dirs": DIRS,
    }
