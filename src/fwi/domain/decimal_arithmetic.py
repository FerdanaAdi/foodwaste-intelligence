"""Exact finite decimal addition/subtraction, independent of ambient precision.

The working precision is derived from actual operand exponents/digits and the
number of terms (including the zero seed). It is not a business precision cap
or a quantization policy. Any unexpected rounding raises instead of hiding loss.
"""
from decimal import Decimal, localcontext, Inexact, Rounded, MAX_EMAX, MIN_EMIN

def exact_sum(values):
    terms = []
    for value in values:
        if isinstance(value, int) and not isinstance(value, bool):
            value = Decimal(value)
        if not isinstance(value, Decimal):
            raise TypeError("Exact decimal arithmetic requires Decimal or integer, never float/bool")
        if not value.is_finite():
            raise ValueError("Exact decimal arithmetic requires finite operands")
        terms.append(value)
    if not terms:
        return Decimal(0)
    lowest = min(0, *(v.as_tuple().exponent for v in terms))
    highest = max((v.adjusted() for v in terms if v), default=0)
    # Enough aligned coefficient digits plus conservative carry space for every term.
    precision = max(1, highest - lowest + 1) + len(str(len(terms) + 1)) + 1
    with localcontext() as context:
        context.prec = precision
        context.Emax = MAX_EMAX
        context.Emin = MIN_EMIN
        context.clamp = 0
        context.traps[Inexact] = True
        context.traps[Rounded] = True
        return sum(terms, Decimal(0))

def exact_difference(left, right):
    # Unary minus can round under the ambient context; copy_negate cannot.
    if isinstance(right, int) and not isinstance(right, bool):
        right = Decimal(right)
    if not isinstance(right, Decimal):
        raise TypeError("Exact decimal arithmetic requires Decimal or integer")
    return exact_sum((left, right.copy_negate()))
