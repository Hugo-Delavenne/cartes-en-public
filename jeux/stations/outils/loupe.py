"""Loupe radiale de la carte (option A′).

La distance r (km) au centre de Paris devient f(r) ; la direction vue du centre ne change pas.
  f(r) = r / (1 + (r/r1)^p)^((1-a)/p), puis normalisée pour que f(r_max) = 1.
Près du centre (r << r1), f est linéaire : Paris est agrandi sans déformation.
Loin (r >> r1), f se comporte comme r^a : le rapport entre l'échelle le long des cercles (f/r) et l'échelle le
long des rayons (f') tend vers 1/a. C'est ce rapport qui tord les lignes de banlieue ; il reste borné.
Idée de loupe : M. Sarkar, M. H. Brown, « Graphical Fisheye Views of Graphs », CHI 1992 ; ici la loupe est fixe.
"""
import math


class Loupe:
    def __init__(self, a=0.45, r1=4.0, p=2.0, r_max=100.0):
        self.a, self.r1, self.p = a, r1, p
        self.norm = 1.0
        self.norm = 1.0 / self.brut(r_max)

    def brut(self, r):
        return r / (1 + (r / self.r1) ** self.p) ** ((1 - self.a) / self.p)

    def __call__(self, r):
        return self.norm * self.brut(r)

    def point(self, dx, dy):
        r = math.hypot(dx, dy)
        if r < 1e-9:
            return 0.0, 0.0
        k = self(r) / r
        return dx * k, dy * k
