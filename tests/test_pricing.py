import unittest
from datetime import datetime, timedelta, timezone
from decimal import Decimal

from backend.app.main import price_for
from backend.app.models import Equipment
from fastapi import HTTPException


class RentalPriceTests(unittest.TestCase):
    def setUp(self):
        self.equipment = Equipment(hourly_price=Decimal("500.00"), daily_price=Decimal("3500.00"))
        self.start = datetime(2027, 2, 10, 8, 0, tzinfo=timezone.utc)

    def test_hourly_price_rounds_up_partial_hours(self):
        total = price_for(self.equipment, self.start, self.start + timedelta(minutes=61), "hourly")
        self.assertEqual(total, Decimal("1000.00"))

    def test_daily_price_rounds_up_partial_days(self):
        total = price_for(self.equipment, self.start, self.start + timedelta(days=1, hours=1), "daily")
        self.assertEqual(total, Decimal("7000.00"))

    def test_rejects_non_positive_duration(self):
        with self.assertRaises(HTTPException):
            price_for(self.equipment, self.start, self.start, "hourly")

    def test_rejects_timezone_naive_datetimes(self):
        with self.assertRaises(HTTPException):
            price_for(self.equipment, datetime(2027, 2, 10), datetime(2027, 2, 10, 1), "hourly")


if __name__ == "__main__":
    unittest.main()
