from decimal import Decimal
import json
import math
import pytest
from pydantic import ValidationError

from app.schemas.coa import ArithmeticCalculateRequest
from app.simulator.floating_point.simulator import (
    IEEE754FareSimulator,
    f32_add,
    f32_div,
    f32_mul,
    f32_sub,
    inspect_float32,
    to_float32,
)


def test_known_binary32_bit_patterns() -> None:
    one = inspect_float32(1.0)
    assert one.sign_bit == "0"
    assert one.exponent_bits == "01111111"
    assert one.exponent_biased == 127
    assert one.exponent_unbiased == 0
    assert one.mantissa_bits == "0" * 23
    assert one.hex_repr == "0x3F800000"
    assert one.classification == "normal"

    half = inspect_float32(0.5)
    assert half.sign_bit == "0"
    assert half.exponent_bits == "01111110"
    assert half.exponent_biased == 126
    assert half.exponent_unbiased == -1
    assert half.mantissa_bits == "0" * 23
    assert half.hex_repr == "0x3F000000"

    neg_two = inspect_float32(-2.0)
    assert neg_two.sign_bit == "1"
    assert neg_two.hex_repr == "0xC0000000"


def test_special_binary32_values_zero_subnormal_inf_nan() -> None:
    pos_zero = inspect_float32(0.0)
    assert pos_zero.classification == "zero"
    assert pos_zero.sign_bit == "0"
    assert pos_zero.hex_repr == "0x00000000"

    neg_zero = inspect_float32(-0.0)
    assert neg_zero.classification == "negative zero"
    assert neg_zero.sign_bit == "1"
    assert neg_zero.binary_32bit.replace(" ", "") == "10000000000000000000000000000000"
    assert neg_zero.hex_repr == "0x80000000"

    sub = inspect_float32(1e-40)
    assert sub.classification == "subnormal"
    assert sub.exponent_biased == 0
    assert sub.exponent_unbiased == -126

    pos_inf = inspect_float32(float("inf"))
    assert pos_inf.classification == "infinity"
    assert pos_inf.hex_repr == "0x7F800000"

    neg_inf = inspect_float32(float("-inf"))
    assert neg_inf.classification == "infinity"
    assert neg_inf.sign_bit == "1"
    assert neg_inf.hex_repr == "0xFF800000"
    assert neg_inf.float32_value is None

    nan_val = inspect_float32(float("nan"))
    assert nan_val.classification == "nan"
    assert nan_val.float32_value is None


def test_f32_sub_and_f32_div_edge_cases() -> None:
    assert f32_sub(10.5, 0.25) == 10.25
    # 16777216.0 - 1.0 in float32 rounds back to 16777216.0 (or 16777215.0? 16777216 - 1 = 16777215 exact, whereas 16777218 - 1 = 16777216)
    assert f32_sub(16777218.0, 1.0) == 16777216.0

    pos_inf = f32_div(5.0, 0.0)
    assert math.isinf(pos_inf) and pos_inf > 0

    neg_inf = f32_div(-5.0, 0.0)
    assert math.isinf(neg_inf) and neg_inf < 0

    nan_res = f32_div(0.0, 0.0)
    assert math.isnan(nan_res)


def test_inexact_decimal_and_intermediate_quantization() -> None:
    tenth = inspect_float32(0.1)
    assert tenth.float32_value != 0.1
    assert tenth.hex_repr == "0x3DCCCCCD"

    acc = to_float32(16777216.0)
    acc = f32_add(acc, 1.0)
    acc = f32_add(acc, 1.0)
    assert acc == 16777216.0


def test_overflow_and_underflow_detection() -> None:
    assert math.isinf(to_float32(1e39))
    assert math.isinf(f32_mul(1e25, 1e20))
    assert to_float32(1e-46) == 0.0


def test_arithmetic_underflow_subnormal_and_zero_in_fare_pipeline() -> None:
    # Subnormal intermediate GST: 1e-38 * (1 / 100) = 1e-40 (subnormal in binary32)
    req_sub = ArithmeticCalculateRequest(
        base_fare=Decimal("1e-38"),
        gst_percent=Decimal("1"),
        tatkal_percent=Decimal("0"),
        cancellation_percent=Decimal("0"),
        batch_bookings=1,
    )
    res_sub = IEEE754FareSimulator().evaluate(req_sub)
    assert res_sub.underflow_detected is True
    assert res_sub.subnormal_detected is True
    assert res_sub.underflow_to_zero_detected is False

    # Flush-to-zero underflow in intermediate GST: 1e-44 * (1 / 100) = 1e-46 -> 0.0 in binary32
    req_zero = ArithmeticCalculateRequest(
        base_fare=Decimal("1e-44"),
        gst_percent=Decimal("1"),
        tatkal_percent=Decimal("0"),
        cancellation_percent=Decimal("0"),
        batch_bookings=1,
    )
    res_zero = IEEE754FareSimulator().evaluate(req_zero)
    assert res_zero.underflow_detected is True
    assert res_zero.underflow_to_zero_detected is True


def test_high_precision_decimal_preservation() -> None:
    req = ArithmeticCalculateRequest.model_validate(
        {
            "base_fare": "1245.1234567890123456789",
            "gst_percent": "5",
            "tatkal_percent": "30",
            "cancellation_percent": "25",
            "batch_bookings": 1,
        }
    )
    res = IEEE754FareSimulator().evaluate(req)
    assert res.components[0].exact_decimal == "1245.1234567890123456789"
    # Total = 1245.1234567890123456789 * 1.35 = 1680.916666665166666666515
    expected_total = Decimal("1245.1234567890123456789") * Decimal("1.35")
    assert Decimal(res.total_payable_exact) == expected_total


def test_non_finite_json_serialization_safety() -> None:
    # Direct Python call producing overflow in batch or inspect_value must serialize cleanly with allow_nan=False
    req = ArithmeticCalculateRequest(
        base_fare=Decimal("1000000"),
        gst_percent=Decimal("100"),
        tatkal_percent=Decimal("200"),
        cancellation_percent=Decimal("0"),
        batch_bookings=1,
        inspect_value=1e39,
    )
    res = IEEE754FareSimulator().evaluate(req)
    assert res.overflow_detected is True
    assert res.custom_inspection is not None
    assert res.custom_inspection.float32_value is None
    # Must serialize with strict allow_nan=False!
    dumped = json.dumps(res.model_dump(mode="json"), allow_nan=False)
    assert "Infinity" in dumped or "infinity" in dumped


def test_fare_calculation_matches_decimal_reference_and_tracks_error() -> None:
    req = ArithmeticCalculateRequest(
        base_fare=Decimal("1245.50"),
        gst_percent=Decimal("5.0"),
        tatkal_percent=Decimal("30.0"),
        cancellation_percent=Decimal("25.0"),
        batch_bookings=5000,
    )
    res = IEEE754FareSimulator().evaluate(req)

    assert Decimal(res.total_payable_exact) == Decimal("1681.425")
    assert Decimal(res.refund_exact) == Decimal("1261.06875")
    assert res.total_payable_abs_error is not None and res.total_payable_abs_error >= 0.0
    assert res.batch_abs_error is not None and res.batch_abs_error > 0.0
    assert len(res.components) == 5


def test_invalid_fare_inputs_rejected() -> None:
    with pytest.raises(ValidationError):
        ArithmeticCalculateRequest(base_fare=Decimal("-100.0"))
    with pytest.raises(ValidationError):
        ArithmeticCalculateRequest(base_fare=Decimal("0.0"))
    with pytest.raises(ValidationError):
        ArithmeticCalculateRequest(gst_percent=Decimal("-5.0"))
    with pytest.raises(ValidationError):
        ArithmeticCalculateRequest(base_fare=Decimal("NaN"))
