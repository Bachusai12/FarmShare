from datetime import datetime
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, ConfigDict, EmailStr, Field


class RegisterIn(BaseModel):
    full_name: str = Field(min_length=2, max_length=120)
    email: EmailStr
    mobile: str = Field(min_length=8, max_length=24)
    password: str = Field(min_length=8, max_length=128)
    confirm_password: str = Field(min_length=8, max_length=128)
    village: str = Field(min_length=1, max_length=100)
    district: str = Field(min_length=1, max_length=100)
    state: str = Field(min_length=1, max_length=100)


class LoginIn(BaseModel):
    email: EmailStr
    password: str = Field(min_length=1, max_length=128)


class EquipmentUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=120)
    category_id: int | None = Field(default=None, gt=0)
    description: str | None = Field(default=None, min_length=10, max_length=4000)
    location: str | None = Field(default=None, min_length=2, max_length=200)
    hourly_price: Decimal | None = Field(default=None, ge=0, le=99999999)
    daily_price: Decimal | None = Field(default=None, ge=0, le=99999999)
    available: bool | None = None
    show_contact: bool | None = None


class BookingCreate(BaseModel):
    equipment_id: int = Field(gt=0)
    start_at: datetime
    end_at: datetime
    rental_type: Literal["hourly", "daily"]


class PriceRequest(BaseModel):
    equipment_id: int = Field(gt=0)
    start_at: datetime
    end_at: datetime
    rental_type: Literal["hourly", "daily"]


class ContactIn(BaseModel):
    name: str = Field(min_length=2, max_length=120)
    email: EmailStr
    phone: str = Field(min_length=8, max_length=24)
    message: str = Field(min_length=10, max_length=4000)


class ReviewCreate(BaseModel):
    rating: int = Field(ge=1, le=5)
    comment: str = Field(min_length=10, max_length=2000)


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    full_name: str
    email: EmailStr
    mobile: str
    village: str
    district: str
    state: str
