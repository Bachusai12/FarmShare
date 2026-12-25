import math
import uuid
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from decimal import Decimal
from pathlib import Path

from fastapi import Depends, FastAPI, File, Form, HTTPException, Query, UploadFile
from fastapi.responses import FileResponse
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from fastapi.staticfiles import StaticFiles
from sqlalchemy import func, inspect, or_, select, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, joinedload

from .database import Base, SessionLocal, engine, get_db
from .models import Booking, Category, ContactMessage, Equipment, Payment, Review, User
from .schemas import BookingCreate, ContactIn, EquipmentUpdate, LoginIn, PriceRequest, RegisterIn, ReviewCreate, UserOut
from .security import create_access_token, decode_access_token, hash_password, verify_password


ROOT_DIR = Path(__file__).resolve().parents[2]
FRONTEND_DIR = ROOT_DIR / "frontend"
UPLOAD_DIR = FRONTEND_DIR / "uploads"
UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
MAX_IMAGE_BYTES = 5 * 1024 * 1024
CATEGORIES = [
    ("Tractors", "tractors"),
    ("Harvesters", "harvesters"),
    ("Rotavators", "rotavators"),
    ("Cultivators", "cultivators"),
    ("Water Pumps", "water-pumps"),
    ("Sprayers", "sprayers"),
    ("Seed Drills", "seed-drills"),
    ("Agricultural Tools", "agricultural-tools"),
]


@asynccontextmanager
async def lifespan(_: FastAPI):
    Base.metadata.create_all(bind=engine)
    equipment_columns = {column["name"] for column in inspect(engine).get_columns("equipment")}
    if "show_contact" not in equipment_columns:
        with engine.begin() as connection:
            connection.execute(text("ALTER TABLE equipment ADD COLUMN show_contact BOOLEAN NOT NULL DEFAULT FALSE"))
    with SessionLocal() as db:
        for name, slug in CATEGORIES:
            if db.scalar(select(Category).where(Category.slug == slug)) is None:
                db.add(Category(name=name, slug=slug))
        db.commit()
    yield


app = FastAPI(title="FarmShare API", version="1.0.0", lifespan=lifespan)
app.mount("/assets", StaticFiles(directory=str(FRONTEND_DIR)), name="assets")
bearer = HTTPBearer(auto_error=False)


def current_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer),
    db: Session = Depends(get_db),
) -> User:
    user_id = decode_access_token(credentials.credentials) if credentials else None
    user = db.get(User, user_id) if user_id else None
    if user is None:
        raise HTTPException(status_code=401, detail="Please sign in to continue.")
    return user


def equipment_ratings(db: Session, items: list[Equipment]) -> dict[int, tuple[float, int]]:
    if not items:
        return {}
    rows = db.execute(
        select(Booking.equipment_id, func.avg(Review.rating), func.count(Review.id))
        .join(Review, Review.booking_id == Booking.id)
        .where(Booking.equipment_id.in_([item.id for item in items]))
        .group_by(Booking.equipment_id)
    ).all()
    return {equipment_id: (float(average), int(count)) for equipment_id, average, count in rows}


def equipment_payload(item: Equipment, rating: tuple[float, int] | None = None) -> dict:
    return {
        "id": item.id,
        "name": item.name,
        "description": item.description,
        "image_url": f"/assets/{item.image_path}" if item.image_path else None,
        "location": item.location,
        "hourly_price": float(item.hourly_price),
        "daily_price": float(item.daily_price),
        "average_rating": rating[0] if rating else None,
        "review_count": rating[1] if rating else 0,
        "available": item.available,
        "show_contact": item.show_contact,
        "created_at": item.created_at,
        "owner": {"id": item.owner.id, "full_name": item.owner.full_name, "village": item.owner.village,
                  "contact_phone": item.owner.mobile if item.show_contact else None},
        "category": {"id": item.category.id, "name": item.category.name, "slug": item.category.slug},
    }


def booking_payload(booking: Booking) -> dict:
    return {
        "id": booking.id,
        "equipment_id": booking.equipment_id,
        "equipment_name": booking.equipment.name,
        "equipment_image_url": f"/assets/{booking.equipment.image_path}" if booking.equipment.image_path else None,
        "owner_id": booking.equipment.owner_id,
        "owner_name": booking.equipment.owner.full_name,
        "renter_id": booking.renter_id,
        "renter_name": booking.renter.full_name,
        "start_at": booking.start_at,
        "end_at": booking.end_at,
        "rental_type": booking.rental_type,
        "total_price": float(booking.total_price),
        "status": booking.status,
        "reviewed": booking.review is not None,
        "created_at": booking.created_at,
    }


def price_for(equipment: Equipment, start_at: datetime, end_at: datetime, rental_type: str) -> Decimal:
    if start_at.tzinfo is None or end_at.tzinfo is None:
        raise HTTPException(status_code=422, detail="Booking times must include a timezone.")
    seconds = (end_at - start_at).total_seconds()
    if seconds <= 0:
        raise HTTPException(status_code=422, detail="End time must be after start time.")
    unit_seconds, unit_price = (
        (3600, equipment.hourly_price) if rental_type == "hourly"
        else (86400, equipment.daily_price)
    )
    units = math.ceil(seconds / unit_seconds)
    return (unit_price * units).quantize(Decimal("0.01"))


def require_owner(item: Equipment, user: User) -> None:
    if item.owner_id != user.id:
        raise HTTPException(status_code=403, detail="Only the equipment owner can do that.")


async def save_image(image: UploadFile | None) -> str | None:
    if image is None or not image.filename:
        return None
    if image.content_type not in {"image/jpeg", "image/png", "image/webp"}:
        raise HTTPException(status_code=415, detail="Upload a JPG, PNG, or WebP image.")
    content = await image.read(MAX_IMAGE_BYTES + 1)
    if len(content) > MAX_IMAGE_BYTES:
        raise HTTPException(status_code=413, detail="Images must be 5 MB or smaller.")
    signatures = {
        "image/jpeg": content.startswith(b"\xff\xd8\xff"),
        "image/png": content.startswith(b"\x89PNG\r\n\x1a\n"),
        "image/webp": len(content) >= 12 and content[:4] == b"RIFF" and content[8:12] == b"WEBP",
    }
    if not signatures[image.content_type]:
        raise HTTPException(status_code=415, detail="The uploaded file is not a valid image.")
    ext = {"image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp"}[image.content_type]
    filename = f"{uuid.uuid4().hex}{ext}"
    (UPLOAD_DIR / filename).write_bytes(content)
    return f"uploads/{filename}"


@app.get("/api/health")
def health():
    return {"status": "ok"}


@app.post("/api/auth/register", status_code=201)
def register(payload: RegisterIn, db: Session = Depends(get_db)):
    if payload.password != payload.confirm_password:
        raise HTTPException(status_code=422, detail="Passwords do not match.")
    user = User(
        full_name=payload.full_name.strip(),
        email=str(payload.email).lower(),
        mobile=payload.mobile.strip(),
        password_hash=hash_password(payload.password),
        village=payload.village.strip(),
        district=payload.district.strip(),
        state=payload.state.strip(),
    )
    db.add(user)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="An account with this email already exists.")
    db.refresh(user)
    return {"access_token": create_access_token(user.id), "token_type": "bearer", "user": UserOut.model_validate(user)}


@app.post("/api/auth/login")
def login(payload: LoginIn, db: Session = Depends(get_db)):
    user = db.scalar(select(User).where(User.email == str(payload.email).lower()))
    if user is None or not verify_password(payload.password, user.password_hash):
        raise HTTPException(status_code=401, detail="Email or password is incorrect.")
    return {"access_token": create_access_token(user.id), "token_type": "bearer", "user": UserOut.model_validate(user)}


@app.get("/api/auth/me", response_model=UserOut)
def profile(user: User = Depends(current_user)):
    return user


@app.get("/api/categories")
def categories(db: Session = Depends(get_db)):
    return db.scalars(select(Category).order_by(Category.id)).all()


@app.get("/api/equipment")
def search_equipment(
    q: str | None = Query(default=None, max_length=120),
    category_id: int | None = Query(default=None, gt=0),
    location: str | None = Query(default=None, max_length=200),
    max_price: Decimal | None = Query(default=None, ge=0),
    limit: int = Query(default=24, ge=1, le=60),
    db: Session = Depends(get_db),
):
    query = select(Equipment).options(joinedload(Equipment.owner), joinedload(Equipment.category)).where(Equipment.available.is_(True))
    if q and q.strip():
        term = f"%{q.strip()}%"
        query = query.where(or_(Equipment.name.ilike(term), Equipment.description.ilike(term)))
    if category_id:
        query = query.where(Equipment.category_id == category_id)
    if location and location.strip():
        query = query.where(Equipment.location.ilike(f"%{location.strip()}%"))
    if max_price is not None:
        query = query.where(Equipment.hourly_price <= max_price)
    items = db.scalars(query.order_by(Equipment.created_at.desc()).limit(limit)).unique().all()
    ratings = equipment_ratings(db, items)
    return [equipment_payload(item, ratings.get(item.id)) for item in items]


@app.post("/api/equipment", status_code=201)
async def create_equipment(
    name: str = Form(..., min_length=2, max_length=120),
    category_id: int = Form(..., gt=0),
    description: str = Form(..., min_length=10, max_length=4000),
    location: str = Form(..., min_length=2, max_length=200),
    hourly_price: Decimal = Form(..., ge=0, le=99999999),
    daily_price: Decimal = Form(..., ge=0, le=99999999),
    available: bool = Form(default=True),
    show_contact: bool = Form(default=False),
    image: UploadFile | None = File(default=None),
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
):
    if len(name.strip()) < 2 or len(description.strip()) < 10 or len(location.strip()) < 2:
        raise HTTPException(status_code=422, detail="Equipment name, description, and location must not be blank.")
    if db.get(Category, category_id) is None:
        raise HTTPException(status_code=422, detail="Choose a valid equipment category.")
    item = Equipment(
        owner_id=user.id,
        category_id=category_id,
        name=name.strip(),
        description=description.strip(),
        location=location.strip(),
        hourly_price=hourly_price,
        daily_price=daily_price,
        available=available,
        show_contact=show_contact,
        image_path=await save_image(image),
    )
    db.add(item)
    db.commit()
    db.refresh(item)
    return equipment_payload(item)


@app.get("/api/equipment/mine")
def my_equipment(user: User = Depends(current_user), db: Session = Depends(get_db)):
    items = db.scalars(
        select(Equipment).options(joinedload(Equipment.owner), joinedload(Equipment.category))
        .where(Equipment.owner_id == user.id).order_by(Equipment.created_at.desc())
    ).unique().all()
    ratings = equipment_ratings(db, items)
    return [equipment_payload(item, ratings.get(item.id)) for item in items]


@app.get("/api/equipment/{equipment_id}")
def equipment_detail(equipment_id: int, db: Session = Depends(get_db)):
    item = db.scalar(
        select(Equipment).options(joinedload(Equipment.owner), joinedload(Equipment.category))
        .where(Equipment.id == equipment_id)
    )
    if item is None:
        raise HTTPException(status_code=404, detail="Equipment not found.")
    return equipment_payload(item, equipment_ratings(db, [item]).get(item.id))


@app.patch("/api/equipment/{equipment_id}")
def update_equipment(
    equipment_id: int,
    payload: EquipmentUpdate,
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
):
    item = db.get(Equipment, equipment_id)
    if item is None:
        raise HTTPException(status_code=404, detail="Equipment not found.")
    require_owner(item, user)
    updates = payload.model_dump(exclude_unset=True)
    for key, value in updates.items():
        if value is None:
            raise HTTPException(status_code=422, detail=f"{key} cannot be empty.")
        if key == "category_id" and db.get(Category, value) is None:
            raise HTTPException(status_code=422, detail="Choose a valid equipment category.")
        setattr(item, key, value)
    db.commit()
    db.refresh(item)
    return equipment_payload(item, equipment_ratings(db, [item]).get(item.id))


@app.post("/api/equipment/{equipment_id}/image")
async def update_equipment_image(
    equipment_id: int,
    image: UploadFile = File(...),
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
):
    item = db.get(Equipment, equipment_id)
    if item is None:
        raise HTTPException(status_code=404, detail="Equipment not found.")
    require_owner(item, user)
    item.image_path = await save_image(image)
    db.commit()
    db.refresh(item)
    return equipment_payload(item, equipment_ratings(db, [item]).get(item.id))


@app.delete("/api/equipment/{equipment_id}", status_code=204)
def delete_equipment(equipment_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    item = db.get(Equipment, equipment_id)
    if item is None:
        raise HTTPException(status_code=404, detail="Equipment not found.")
    require_owner(item, user)
    if db.scalar(select(Booking.id).where(Booking.equipment_id == item.id).limit(1)) is not None:
        raise HTTPException(status_code=409, detail="Equipment with booking history cannot be deleted. Mark it unavailable instead.")
    db.delete(item)
    db.commit()


@app.post("/api/bookings/price")
def calculate_rental_price(payload: PriceRequest, db: Session = Depends(get_db)):
    item = db.get(Equipment, payload.equipment_id)
    if item is None:
        raise HTTPException(status_code=404, detail="Equipment not found.")
    total = price_for(item, payload.start_at, payload.end_at, payload.rental_type)
    return {"total_price": float(total), "currency": "INR"}


@app.post("/api/bookings", status_code=201)
def create_booking(payload: BookingCreate, user: User = Depends(current_user), db: Session = Depends(get_db)):
    item = db.get(Equipment, payload.equipment_id)
    if item is None or not item.available:
        raise HTTPException(status_code=404, detail="This equipment is not available.")
    if item.owner_id == user.id:
        raise HTTPException(status_code=422, detail="You cannot book your own equipment.")
    if payload.start_at <= datetime.now(timezone.utc):
        raise HTTPException(status_code=422, detail="Choose a future booking time.")
    total = price_for(item, payload.start_at, payload.end_at, payload.rental_type)
    booking = Booking(
        equipment_id=item.id, renter_id=user.id, start_at=payload.start_at, end_at=payload.end_at,
        rental_type=payload.rental_type, total_price=total,
    )
    db.add(booking)
    db.commit()
    db.refresh(booking)
    booking = db.scalar(
        select(Booking).options(
            joinedload(Booking.equipment).joinedload(Equipment.owner),
            joinedload(Booking.renter),
        ).where(Booking.id == booking.id)
    )
    return booking_payload(booking)


@app.get("/api/bookings/mine")
def my_bookings(user: User = Depends(current_user), db: Session = Depends(get_db)):
    bookings = db.scalars(
        select(Booking).options(
            joinedload(Booking.equipment).joinedload(Equipment.owner),
            joinedload(Booking.renter),
        ).where(Booking.renter_id == user.id).order_by(Booking.created_at.desc())
    ).unique().all()
    return [booking_payload(booking) for booking in bookings]


@app.get("/api/bookings/requests")
def incoming_requests(user: User = Depends(current_user), db: Session = Depends(get_db)):
    bookings = db.scalars(
        select(Booking).join(Equipment).options(
            joinedload(Booking.equipment).joinedload(Equipment.owner),
            joinedload(Booking.renter),
        ).where(Equipment.owner_id == user.id).order_by(Booking.created_at.desc())
    ).unique().all()
    return [booking_payload(booking) for booking in bookings]


@app.post("/api/bookings/{booking_id}/decision")
def decide_booking(
    booking_id: int,
    decision: str = Query(pattern="^(accept|reject)$"),
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
):
    booking = db.scalar(
        select(Booking).options(joinedload(Booking.equipment), joinedload(Booking.renter))
        .where(Booking.id == booking_id).with_for_update()
    )
    if booking is None:
        raise HTTPException(status_code=404, detail="Booking request not found.")
    require_owner(booking.equipment, user)
    if booking.status != "pending":
        raise HTTPException(status_code=409, detail="This request has already been resolved.")
    if decision == "accept":
        db.scalar(select(Equipment.id).where(Equipment.id == booking.equipment_id).with_for_update())
        overlap = db.scalar(
            select(Booking.id).where(
                Booking.equipment_id == booking.equipment_id,
                Booking.status == "accepted",
                Booking.start_at < booking.end_at,
                Booking.end_at > booking.start_at,
                Booking.id != booking.id,
            ).limit(1)
        )
        if overlap is not None:
            raise HTTPException(status_code=409, detail="This time conflicts with another confirmed booking.")
        booking.status = "accepted"
        db.add(Payment(booking_id=booking.id, amount=booking.total_price, status="pending"))
    else:
        booking.status = "rejected"
    db.commit()
    db.refresh(booking)
    return booking_payload(booking)


@app.post("/api/bookings/{booking_id}/cancel")
def cancel_booking(booking_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    booking = db.scalar(
        select(Booking).options(joinedload(Booking.equipment), joinedload(Booking.renter))
        .where(Booking.id == booking_id).with_for_update()
    )
    if booking is None:
        raise HTTPException(status_code=404, detail="Booking not found.")
    if booking.renter_id != user.id and booking.equipment.owner_id != user.id:
        raise HTTPException(status_code=403, detail="You are not part of this booking.")
    if booking.status not in {"pending", "accepted"}:
        raise HTTPException(status_code=409, detail="This booking can no longer be cancelled.")
    booking.status = "cancelled"
    db.commit()
    return {"id": booking.id, "status": booking.status}


@app.get("/api/reviews")
def list_reviews(limit: int = Query(default=6, ge=1, le=30), db: Session = Depends(get_db)):
    reviews = db.scalars(
        select(Review).options(joinedload(Review.reviewer), joinedload(Review.booking).joinedload(Booking.equipment))
        .order_by(Review.created_at.desc()).limit(limit)
    ).unique().all()
    return [{
        "id": review.id,
        "rating": review.rating,
        "comment": review.comment,
        "reviewer_name": review.reviewer.full_name,
        "reviewer_village": review.reviewer.village,
        "equipment_name": review.booking.equipment.name,
    } for review in reviews]


@app.post("/api/bookings/{booking_id}/review", status_code=201)
def create_review(
    booking_id: int,
    payload: ReviewCreate,
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
):
    booking = db.scalar(
        select(Booking).options(joinedload(Booking.review))
        .where(Booking.id == booking_id).with_for_update(of=Booking)
    )
    if booking is None:
        raise HTTPException(status_code=404, detail="Booking not found.")
    if booking.renter_id != user.id:
        raise HTTPException(status_code=403, detail="Only the renter can review this booking.")
    end_at = booking.end_at
    if end_at.tzinfo is None:
        end_at = end_at.replace(tzinfo=timezone.utc)
    if booking.status not in {"accepted", "completed"} or end_at >= datetime.now(timezone.utc):
        raise HTTPException(status_code=409, detail="You can review a rental after its confirmed booking has ended.")
    if booking.review is not None:
        raise HTTPException(status_code=409, detail="This booking already has a review.")
    if len(payload.comment.strip()) < 10:
        raise HTTPException(status_code=422, detail="Review comments must contain at least 10 non-space characters.")
    booking.status = "completed"
    review = Review(booking_id=booking.id, reviewer_id=user.id, rating=payload.rating, comment=payload.comment.strip())
    db.add(review)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="This booking already has a review.")
    return {"message": "Thanks for sharing your experience."}


@app.get("/api/dashboard")
def dashboard(user: User = Depends(current_user), db: Session = Depends(get_db)):
    listed = db.scalars(
        select(Equipment).options(joinedload(Equipment.owner), joinedload(Equipment.category))
        .where(Equipment.owner_id == user.id).order_by(Equipment.created_at.desc())
    ).unique().all()
    bookings = db.scalars(
        select(Booking).join(Equipment).options(
            joinedload(Booking.equipment).joinedload(Equipment.owner), joinedload(Booking.renter)
        ).where(or_(Booking.renter_id == user.id, Equipment.owner_id == user.id))
        .order_by(Booking.created_at.desc())
    ).unique().all()
    earnings = db.scalar(
        select(func.coalesce(func.sum(Booking.total_price), 0))
        .join(Equipment).where(Equipment.owner_id == user.id, Booking.status == "accepted")
    )
    ratings = equipment_ratings(db, listed)
    return {
        "user": UserOut.model_validate(user),
        "equipment": [equipment_payload(item, ratings.get(item.id)) for item in listed],
        "bookings": [booking_payload(booking) for booking in bookings],
        "incoming_requests": [booking_payload(booking) for booking in bookings if booking.equipment.owner_id == user.id],
        "earnings": float(earnings),
    }


@app.post("/api/contact", status_code=201)
def contact(payload: ContactIn, db: Session = Depends(get_db)):
    message = ContactMessage(
        name=payload.name.strip(), email=str(payload.email).lower(),
        phone=payload.phone.strip(), message=payload.message.strip(),
    )
    db.add(message)
    db.commit()
    return {"message": "Thanks for reaching out. Our team will be in touch."}


@app.get("/")
def home():
    return FileResponse(FRONTEND_DIR / "index.html")
