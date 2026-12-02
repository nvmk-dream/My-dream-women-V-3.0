import { Router, type IRouter } from "express";
import path from "path";
import healthRouter from "./health";
import cloudinaryRouter from "./cloudinary";
import chatRouter from "./chat";
import guideRouter from "./project-guide";
import pushRouter from "./push";
import faceswapRouter from "./faceswap";
import imageToPromptRouter from "./image-to-prompt";
import generateImageRouter from "./generate-image";
import analyzeFileRouter from "./analyze-file";
import mediaChatRouter from "./media-chat";
import appConfigRouter from "./app-config";
import avatarProfileRouter from "./avatar-profile";
import googleDriveRouter from "./google-drive";
import storySaveRouter from "./story-save";
import photoStylesRouter from "./photo-styles";
import characterUrlsRouter from "./character-urls";
import comfyRelayRouter from "./comfy-relay";

const router: IRouter = Router();

router.use(healthRouter);
router.use(cloudinaryRouter);
router.use(chatRouter);
router.use(guideRouter);
router.use(pushRouter);
router.use(faceswapRouter);
router.use(imageToPromptRouter);
router.use(generateImageRouter);
router.use(analyzeFileRouter);
router.use(mediaChatRouter);
router.use(appConfigRouter);
router.use(avatarProfileRouter);
router.use(googleDriveRouter);
router.use(storySaveRouter);
router.use(photoStylesRouter);
router.use(characterUrlsRouter);
router.use(comfyRelayRouter);

import fs from "fs";

// Temporary backup download route
router.get("/download/backup", (_req, res) => {
  const file = path.join(process.cwd(), "backup.zip");
  if (fs.existsSync(file)) {
    res.download(file, "replit-my girles.zip");
  } else {
    res.status(404).json({ error: "Backup archive has been cleaned up to reduce repo size" });
  }
});

export default router;
