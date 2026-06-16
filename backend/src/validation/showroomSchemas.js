import { z } from "zod";

const name = z.string().trim().min(1).max(200);
const vector3 = z.array(z.number().finite()).length(3);
const positiveVector3 = z.array(z.number().finite().positive()).length(3);
const walkSpeed = z.number().finite().min(1).max(20);

const SPACE_TYPES = ["INFINITE_STUDIO", "BOUNDED_ROOM", "TEMPLATE"];
const spaceType = z.enum(SPACE_TYPES);

// ─── Room Template ───────────────────────────────────────────────────────────

export const roomTemplateCreateSchema = z
  .object({
    name,
    isBuiltIn: z.boolean().optional(),
    modelAssetId: z.string().optional(),
    thumbnailAssetId: z.string().optional(),
  })
  .strict();

export const roomTemplateUpdateSchema = roomTemplateCreateSchema.partial();

// ─── Showroom ─────────────────────────────────────────────────────────────────

const nonZeroDirection = vector3.refine(
  (v) => v.some((n) => n !== 0),
  { message: "direction must not be zero vector [0, 0, 0]" },
);

const spawnPoint = z
  .object({
    position: vector3,
    direction: nonZeroDirection,
  })
  .strict();

// roomConfig for BOUNDED_ROOM and TEMPLATE (parametric dimensions)
const boundedRoomConfig = z
  .object({
    width: z.number().positive().optional(),
    height: z.number().positive().optional(),
    depth: z.number().positive().optional(),
    floorColor: z.string().optional(),
    wallColor: z.string().optional(),
    walkSpeed: walkSpeed.optional(),
    spawnPoint: spawnPoint.optional(),
    introAnimation: z.boolean().optional(),
    collisionDefault: z.boolean().optional(),
    embedDomainWhitelist: z.array(z.string()).optional(),
  })
  .strict()
  .optional();

// roomConfig for INFINITE_STUDIO
const infiniteStudioConfig = z
  .object({
    workspaceRadius: z.number().min(10).max(500).optional(),
    visitorRadius: z.number().min(5).max(200).optional(),
    floorColor: z.string().optional(),
    backgroundColor: z.string().optional(),
    fogDistance: z.number().min(10).max(500).optional(),
    walkSpeed: walkSpeed.optional(),
    spawnPoint: spawnPoint.optional(),
  })
  .strict()
  .optional();

// Loose roomConfig for requests that don't specify spaceType (allows partial update)
const roomConfig = z
  .object({
    width: z.number().positive().optional(),
    height: z.number().positive().optional(),
    depth: z.number().positive().optional(),
    floorColor: z.string().optional(),
    wallColor: z.string().optional(),
    workspaceRadius: z.number().min(10).max(500).optional(),
    visitorRadius: z.number().min(5).max(200).optional(),
    backgroundColor: z.string().optional(),
    fogDistance: z.number().min(10).max(500).optional(),
    walkSpeed: walkSpeed.optional(),
    spawnPoint: spawnPoint.optional(),
    introAnimation: z.boolean().optional(),
    collisionDefault: z.boolean().optional(),
    embedDomainWhitelist: z.array(z.string()).optional(),
  })
  .strict()
  .optional();

// Cross-field validation: spaceType / roomTemplateId contract
function refineSpaceTypeContract(data, ctx) {
  const st = data.spaceType;
  if (!st) return; // partial update — backend re-validates against stored spaceType
  if ((st === "INFINITE_STUDIO" || st === "BOUNDED_ROOM") && data.roomTemplateId != null) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["roomTemplateId"],
      message: `spaceType ${st} must not have a roomTemplateId`,
    });
  }
  if (st === "TEMPLATE" && !data.roomTemplateId) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["roomTemplateId"],
      message: "spaceType TEMPLATE requires roomTemplateId",
    });
  }
}

export const showroomCreateSchema = z
  .object({
    name,
    description: z.string().trim().max(1000).optional(),
    spaceType: spaceType.optional(),
    roomTemplateId: z.string().optional(),
    roomConfig,
  })
  .strict()
  .superRefine(refineSpaceTypeContract);

export const showroomUpdateSchema = z
  .object({
    name: name.optional(),
    description: z.string().trim().max(1000).optional(),
    spaceType: spaceType.optional(),
    roomTemplateId: z.string().nullable().optional(),
    roomConfig,
    thumbnailAssetId: z.string().nullable().optional(),
  })
  .strict()
  .superRefine(refineSpaceTypeContract);

// ─── Showroom Product Placement ───────────────────────────────────────────────

const overrides = z
  .object({
    environmentId: z.string().nullable().optional(),
    colorId: z.string().nullable().optional(),
    materialId: z.string().nullable().optional(),
    hotspotsVisible: z.boolean().optional(),
    tourAvailable: z.boolean().optional(),
    introAnimation: z.boolean().optional(),
  })
  .strict()
  .nullable()
  .optional();

export const showroomProductCreateSchema = z
  .object({
    productId: z.string(),
    instanceLabel: z.string().trim().max(200).nullable().optional(),
    position: vector3,
    rotation: vector3,
    scale: positiveVector3,
    isInteractive: z.boolean().optional(),
    overrides,
  })
  .strict();

export const showroomProductUpdateSchema = z
  .object({
    instanceLabel: z.string().trim().max(200).nullable().optional(),
    position: vector3.optional(),
    rotation: vector3.optional(),
    scale: positiveVector3.optional(),
    isInteractive: z.boolean().optional(),
    overrides,
  })
  .strict();

const showroomSnapshotProductSchema = z
  .object({
    productId: z.string().min(1),
    instanceLabel: z.string().trim().max(200).nullable(),
    position: vector3,
    rotation: vector3,
    scale: positiveVector3,
    isInteractive: z.boolean(),
    overrides: overrides.unwrap().nullable(),
  })
  .strict();

function refineRoomConfigForSpaceType(data, ctx) {
  const { spaceType: st, roomConfig: rc } = data;
  if (!rc || !st) return;

  const infiniteOnlyFields = ["workspaceRadius", "visitorRadius", "backgroundColor", "fogDistance"];
  const boundedOnlyFields = ["width", "height", "depth", "wallColor", "introAnimation", "collisionDefault", "embedDomainWhitelist"];

  if (st === "INFINITE_STUDIO") {
    for (const field of boundedOnlyFields) {
      if (rc[field] !== undefined) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["roomConfig", field], message: `${field} is not valid for INFINITE_STUDIO` });
      }
    }
  } else if (st === "BOUNDED_ROOM" || st === "TEMPLATE") {
    for (const field of infiniteOnlyFields) {
      if (rc[field] !== undefined) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["roomConfig", field], message: `${field} is not valid for ${st}` });
      }
    }
  }
}

export const showroomSnapshotSchema = z
  .object({
    name,
    description: z.string().trim().max(1000).nullable(),
    spaceType,
    roomTemplateId: z.string().nullable(),
    roomConfig: roomConfig.unwrap().nullable(),
    thumbnailAssetId: z.string().nullable(),
    products: z.array(showroomSnapshotProductSchema).max(500),
  })
  .strict()
  .superRefine(refineSpaceTypeContract)
  .superRefine(refineRoomConfigForSpaceType);
