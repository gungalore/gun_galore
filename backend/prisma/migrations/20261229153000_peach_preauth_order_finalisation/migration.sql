-- One Peach pre-authorisation per multi-item Order is finalised once: one
-- partial capture for the total accepted seller shares, or one full reversal
-- when nothing was accepted. The Order-level CAS claim prevents two workers
-- from sending the final gateway operation.
ALTER TABLE "Order" ADD COLUMN "peachPreauthFinalisingAt" TIMESTAMP(3);
ALTER TABLE "Order" ADD COLUMN "peachPreauthFinalisedAt" TIMESTAMP(3);
