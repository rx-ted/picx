import { z } from '@hono/zod-openapi';

export const ImgItemSchema = z
  .object({
    key: z.string(),
    url: z.string().optional(),
    size: z.number().optional(),
    filename: z.string().optional(),
    uploadedAt: z.number().optional(),
    delToken: z.string().optional(),
    originalName: z.string().optional(),
    uploaderName: z.string().optional(),
    uploadedBy: z.string().optional(),
    storageType: z.enum(['R2', 'HF']).optional(),
    tags: z.array(z.string()).optional(),
    nsfw: z.boolean().optional(),
    nsfwScore: z.number().nullable().optional(),
    isPrivate: z.boolean().optional(),
    isFolder: z.boolean().optional(),
    name: z.string().optional(),
  })
  .passthrough()
  .openapi('ImgItem');

export const ImgListSchema = z
  .object({
    next: z.boolean(),
    cursor: z.string().optional(),
    list: z.array(ImgItemSchema),
    prefixes: z.array(z.string()).optional(),
    canViewAll: z.boolean().optional(),
    total: z.number().optional(),
  })
  .passthrough()
  .openapi('ImgList');

export const FolderSchema = z.object({ name: z.string() }).openapi('Folder');

export const UserInfoSchema = z
  .object({
    id: z.number().optional(),
    login: z.string().optional(),
    name: z.string().optional(),
    avatarUrl: z.string().optional(),
    role: z.enum(['admin', 'user']).optional(),
    canViewAll: z.boolean().optional(),
    isAdmin: z.boolean().optional(),
    storageQuota: z.number().optional(),
    storageUsed: z.number().optional(),
    uploadCount: z.number().optional(),
  })
  .passthrough()
  .openapi('UserInfo');

export const UserStatsSchema = z
  .object({
    totalImages: z.number(),
    totalSize: z.number(),
    totalViews: z.number(),
    recentUploads: z.number(),
  })
  .passthrough()
  .openapi('UserStats');

export const AuthConfigSchema = z
  .object({
    allowTokenLogin: z.boolean(),
    githubLoginEnabled: z.boolean(),
    steamLoginEnabled: z.boolean(),
    googleLoginEnabled: z.boolean(),
    storageProviders: z
      .array(
        z.object({
          type: z.enum(['R2', 'HF']),
          name: z.string(),
          enabled: z.boolean(),
        }),
      )
      .optional(),
    defaultStorage: z.enum(['R2', 'HF']).optional(),
  })
  .passthrough()
  .openapi('AuthConfig');

export const ShareInfoSchema = z
  .object({
    id: z.string(),
    url: z.string(),
    hasPassword: z.boolean(),
    expireAt: z.number().optional(),
    maxViews: z.number().optional(),
  })
  .passthrough()
  .openapi('ShareInfo');

export const ShareDetailSchema = z
  .object({
    id: z.string(),
    hasPassword: z.boolean(),
    expireAt: z.number().optional(),
    maxViews: z.number().nullable().optional(),
    views: z.number(),
    createdAt: z.number(),
  })
  .passthrough()
  .openapi('ShareDetail');

export const AlbumSchema = z
  .object({
    id: z.number(),
    user_id: z.number().optional(),
    name: z.string(),
    description: z.string().nullable().optional(),
    cover_image: z.string().nullable().optional(),
    enableRandomImage: z.boolean().optional(),
    created_at: z.number().optional(),
    updated_at: z.number().optional(),
    imageCount: z.number().optional(),
    shareInfo: z.any().optional(),
  })
  .passthrough()
  .openapi('Album');

export const AlbumImageSchema = z
  .object({
    album_id: z.number().optional(),
    image_url: z.string(),
    image_key: z.string(),
    added_at: z.number().optional(),
    isPrivate: z.boolean().optional(),
  })
  .passthrough()
  .openapi('AlbumImage');

export const ApiKeySchema = z
  .object({
    id: z.string(),
    name: z.string(),
    key_prefix: z.string().optional(),
    key: z.string().optional(),
    created_at: z.string().optional(),
    last_used_at: z.string().nullable().optional(),
    expires_at: z.string().nullable().optional(),
    is_active: z.number().optional(),
  })
  .passthrough()
  .openapi('ApiKey');
