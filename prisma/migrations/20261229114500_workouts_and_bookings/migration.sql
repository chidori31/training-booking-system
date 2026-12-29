CREATE TYPE "BookingStatus" AS ENUM ('RESERVED', 'CONFIRMED', 'WAITLISTED');

CREATE TABLE "Workout" (
    "id" TEXT NOT NULL,
    "title" VARCHAR(120) NOT NULL,
    "startsAt" TIMESTAMPTZ(3) NOT NULL,
    "durationMinutes" INTEGER NOT NULL,
    "capacity" INTEGER NOT NULL,

    CONSTRAINT "Workout_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "Workout_capacity_positive" CHECK ("capacity" > 0),
    CONSTRAINT "Workout_duration_positive" CHECK ("durationMinutes" > 0)
);

CREATE TABLE "Booking" (
    "id" SERIAL NOT NULL,
    "workoutId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "status" "BookingStatus" NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Booking_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "Workout_startsAt_id_idx" ON "Workout"("startsAt", "id");
CREATE INDEX "Booking_workoutId_status_id_idx" ON "Booking"("workoutId", "status", "id");
CREATE INDEX "Booking_userId_idx" ON "Booking"("userId");
CREATE UNIQUE INDEX "Booking_workoutId_userId_key" ON "Booking"("workoutId", "userId");

ALTER TABLE "Booking" ADD CONSTRAINT "Booking_workoutId_fkey" FOREIGN KEY ("workoutId")
    REFERENCES "Workout"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Booking" ADD CONSTRAINT "Booking_userId_fkey" FOREIGN KEY ("userId")
    REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
