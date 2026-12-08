from decimal import Decimal, getcontext
import math
import struct

from app.schemas.coa import (
    ArithmeticCalculateRequest,
    ArithmeticCalculateResult,
    FareComponentComparison,
    IEEE754Breakdown,
)

getcontext().prec = 50

_F32_STRUCT = struct.Struct(">f")
_U32_STRUCT = struct.Struct(">I")


def to_float32(value: float) -> float:
    """Round a Python float to IEEE 754 single-precision (binary32)."""
    try:
        packed = _F32_STRUCT.pack(float(value))
    except OverflowError:
        return math.copysign(float("inf"), value)
    return _F32_STRUCT.unpack(packed)[0]


def f32_add(a: float, b: float) -> float:
    return to_float32(to_float32(a) + to_float32(b))


def f32_sub(a: float, b: float) -> float:
    return to_float32(to_float32(a) - to_float32(b))


def f32_mul(a: float, b: float) -> float:
    return to_float32(to_float32(a) * to_float32(b))


def f32_div(a: float, b: float) -> float:
    b32 = to_float32(b)
    if b32 == 0.0:
        a32 = to_float32(a)
        if a32 == 0.0:
            return float("nan")
        return math.copysign(float("inf"), a32)
    return to_float32(to_float32(a) / b32)


def _safe_float(val: float) -> float | None:
    return val if math.isfinite(val) else None


def _safe_repr(val: float) -> str:
    if math.isnan(val):
        return "NaN"
    if val == float("inf"):
        return "+Infinity"
    if val == float("-inf"):
        return "-Infinity"
    if val == 0.0 and math.copysign(1.0, val) < 0:
        return "-0.0"
    return f"{val:.10g}"


def inspect_float32(value: float, exact_decimal_str: str | None = None) -> IEEE754Breakdown:
    """Inspect exact 32-bit IEEE 754 Sign, Exponent, and Mantissa fields using struct."""
    try:
        packed = _F32_STRUCT.pack(float(value))
    except OverflowError:
        packed = _F32_STRUCT.pack(math.copysign(float("inf"), value))

    bits = _U32_STRUCT.unpack(packed)[0]
    f32_val = _F32_STRUCT.unpack(packed)[0]

    sign_bit = str((bits >> 31) & 1)
    exponent_biased = (bits >> 23) & 0xFF
    exponent_bits = f"{exponent_biased:08b}"
    mantissa_int = bits & 0x7F_FFFF
    mantissa_bits = f"{mantissa_int:023b}"

    if exponent_biased == 0xFF:
        if mantissa_int == 0:
            classification = "infinity"
            exponent_unbiased = 128
            f32_json: float | None = None
            f32_repr = "-Infinity" if sign_bit == "1" else "+Infinity"
        else:
            classification = "nan"
            exponent_unbiased = 128
            f32_json = None
            f32_repr = "NaN"
    elif exponent_biased == 0:
        if mantissa_int == 0:
            classification = "negative zero" if sign_bit == "1" else "zero"
            exponent_unbiased = -127
            f32_json = f32_val
            f32_repr = "-0.0" if sign_bit == "1" else "0.0"
        else:
            classification = "subnormal"
            exponent_unbiased = -126
            f32_json = f32_val
            f32_repr = f"{f32_val:.10g}"
    else:
        classification = "normal"
        exponent_unbiased = exponent_biased - 127
        f32_json = f32_val
        f32_repr = f"{f32_val:.10g}"

    if exact_decimal_str is not None:
        dec_str = exact_decimal_str
    elif math.isnan(value):
        dec_str = "NaN"
    elif value == float("inf"):
        dec_str = "+Infinity"
    elif value == float("-inf"):
        dec_str = "-Infinity"
    elif value == 0.0 and math.copysign(1.0, value) < 0:
        dec_str = "-0.0"
    else:
        dec_str = str(Decimal(str(value)))

    return IEEE754Breakdown(
        value_decimal=dec_str,
        float32_value=f32_json,
        float32_repr=f32_repr,
        hex_repr=f"0x{bits:08X}",
        binary_32bit=f"{sign_bit} {exponent_bits} {mantissa_bits}",
        sign_bit=sign_bit,
        exponent_bits=exponent_bits,
        exponent_biased=exponent_biased,
        exponent_unbiased=exponent_unbiased,
        mantissa_bits=mantissa_bits,
        classification=classification,
    )


def _fmt_decimal(d: Decimal) -> str:
    normalized = d.normalize()
    s = format(normalized, "f")
    if "." in s:
        s = s.rstrip("0").rstrip(".")
    return s or "0"


def _abs_and_rel_error(exact: Decimal, f32_val: float) -> tuple[float | None, float | None]:
    if not math.isfinite(f32_val):
        return None, None
    abs_err = abs(Decimal(str(f32_val)) - exact)
    rel_pct = (abs_err / abs(exact) * Decimal("100")) if exact != 0 else Decimal("0")
    return float(abs_err), float(rel_pct)


class IEEE754FareSimulator:
    """Single-precision IEEE 754 railway fare arithmetic and precision drift analyzer."""

    def evaluate(self, req: ArithmeticCalculateRequest) -> ArithmeticCalculateResult:
        # 1. Exact Decimal Reference directly from Decimal inputs (no float64 truncation)
        d_base = req.base_fare
        d_gst_rate = req.gst_percent / Decimal("100")
        d_tatkal_rate = req.tatkal_percent / Decimal("100")
        d_cancel_rate = req.cancellation_percent / Decimal("100")

        d_gst = d_base * d_gst_rate
        d_tatkal = d_base * d_tatkal_rate
        d_total = d_base + d_gst + d_tatkal
        d_cancel = d_total * d_cancel_rate
        d_refund = d_total - d_cancel

        # 2. Step-by-step IEEE 754 binary32 quantized arithmetic
        f_base = to_float32(float(d_base))
        f_gst_rate = f32_div(float(req.gst_percent), 100.0)
        f_tatkal_rate = f32_div(float(req.tatkal_percent), 100.0)
        f_cancel_rate = f32_div(float(req.cancellation_percent), 100.0)

        f_gst = f32_mul(f_base, f_gst_rate)
        f_tatkal = f32_mul(f_base, f_tatkal_rate)
        f_total = f32_add(f32_add(f_base, f_gst), f_tatkal)
        f_cancel = f32_mul(f_total, f_cancel_rate)
        f_refund = f32_sub(f_total, f_cancel)

        pairs: list[tuple[str, Decimal, float]] = [
            ("Base Fare", d_base, f_base),
            ("GST Amount", d_gst, f_gst),
            ("Tatkal Surcharge", d_tatkal, f_tatkal),
            ("Total Payable", d_total, f_total),
            ("Cancellation Deduction", d_cancel, f_cancel),
        ]

        components: list[FareComponentComparison] = []
        subnormal_detected = False
        underflow_to_zero_detected = False
        underflow_details: list[str] = []

        for label, d_val, f_val in pairs:
            abs_err, rel_pct = _abs_and_rel_error(d_val, f_val)
            bd = inspect_float32(f_val, _fmt_decimal(d_val))
            if d_val != 0 and bd.classification in {"zero", "negative zero"}:
                underflow_to_zero_detected = True
                underflow_details.append(f"{label} underflowed from {_fmt_decimal(d_val)} to binary32 0.0.")
            elif d_val != 0 and bd.classification == "subnormal":
                subnormal_detected = True
                underflow_details.append(f"{label} underflowed into a representable binary32 subnormal ({bd.float32_repr}).")

            components.append(
                FareComponentComparison(
                    label=label,
                    exact_decimal=_fmt_decimal(d_val),
                    float32_value=_safe_float(f_val),
                    float32_repr=_safe_repr(f_val),
                    abs_error=abs_err,
                    relative_error_pct=rel_pct,
                    breakdown=bd,
                )
            )

        # Also check Refund Value for underflow/subnormal
        refund_bd = inspect_float32(f_refund, _fmt_decimal(d_refund))
        if d_refund != 0 and refund_bd.classification in {"zero", "negative zero"}:
            underflow_to_zero_detected = True
            underflow_details.append(f"Refund Value underflowed from {_fmt_decimal(d_refund)} to binary32 0.0.")
        elif d_refund != 0 and refund_bd.classification == "subnormal":
            subnormal_detected = True
            underflow_details.append(f"Refund Value underflowed into a representable binary32 subnormal ({refund_bd.float32_repr}).")

        total_abs_err, _ = _abs_and_rel_error(d_total, f_total)
        refund_abs_err, _ = _abs_and_rel_error(d_refund, f_refund)
        total_breakdown = inspect_float32(f_total, _fmt_decimal(d_total))

        # 3. Batch revenue accumulation in binary32
        d_batch = d_total * Decimal(req.batch_bookings)
        pack = _F32_STRUCT.pack
        unpack = _F32_STRUCT.unpack
        f_batch = 0.0
        for _ in range(req.batch_bookings):
            try:
                f_batch = unpack(pack(f_batch + f_total))[0]
            except OverflowError:
                f_batch = math.copysign(float("inf"), f_total)
                break

        batch_abs_err, batch_rel_pct = _abs_and_rel_error(d_batch, f_batch)

        custom_inspection = None
        overflow_detected = any(not math.isfinite(x) for x in (f_total, f_refund, f_batch))

        if req.inspect_value is not None:
            custom_inspection = inspect_float32(req.inspect_value)
            if req.inspect_value != 0.0 and custom_inspection.classification in {"zero", "negative zero"}:
                underflow_to_zero_detected = True
                underflow_details.append(f"Inspected value {req.inspect_value} flushed to binary32 0.0.")
            elif req.inspect_value != 0.0 and custom_inspection.classification == "subnormal":
                subnormal_detected = True
                underflow_details.append(f"Inspected value {req.inspect_value} is a representable binary32 subnormal.")
            if math.isfinite(req.inspect_value) and custom_inspection.classification == "infinity":
                overflow_detected = True

        underflow_detected = subnormal_detected or underflow_to_zero_detected

        return ArithmeticCalculateResult(
            components=components,
            total_payable_breakdown=total_breakdown,
            total_payable_exact=_fmt_decimal(d_total),
            total_payable_float32=_safe_float(f_total),
            total_payable_repr=_safe_repr(f_total),
            total_payable_abs_error=total_abs_err,
            refund_exact=_fmt_decimal(d_refund),
            refund_float32=_safe_float(f_refund),
            refund_repr=_safe_repr(f_refund),
            refund_abs_error=refund_abs_err,
            batch_bookings=req.batch_bookings,
            batch_total_exact=_fmt_decimal(d_batch),
            batch_total_float32=_safe_float(f_batch),
            batch_total_repr=_safe_repr(f_batch),
            batch_abs_error=batch_abs_err,
            batch_relative_error_pct=batch_rel_pct,
            overflow_detected=overflow_detected,
            underflow_detected=underflow_detected,
            subnormal_detected=subnormal_detected,
            underflow_to_zero_detected=underflow_to_zero_detected,
            underflow_details=underflow_details,
            custom_inspection=custom_inspection,
            formula_steps=[
                f"1. GST Amount = Base ({_fmt_decimal(d_base)}) × ({_fmt_decimal(req.gst_percent)}% / 100) [binary32 quantized]",
                f"2. Tatkal Surcharge = Base ({_fmt_decimal(d_base)}) × ({_fmt_decimal(req.tatkal_percent)}% / 100) [binary32 quantized]",
                "3. Total Payable = (Base + GST) + Tatkal Surcharge [each + quantized to binary32]",
                f"4. Cancellation Deduction = Total Payable × ({_fmt_decimal(req.cancellation_percent)}% / 100)",
                "5. Refund Value = Total Payable - Cancellation Deduction",
                f"6. Batch Drift = Sequential binary32 sum over {req.batch_bookings} bookings vs exact Decimal",
            ],
        )
