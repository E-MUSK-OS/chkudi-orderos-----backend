export const requireMasterAdmin = (req, res, next) => {
  if (!req.user || req.user.role !== "MASTER_ADMIN") {
    return res.status(403).json({
      success: false,
      message: "Master Admin access required.",
    });
  }
  return next();
};
