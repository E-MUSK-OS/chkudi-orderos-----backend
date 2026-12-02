import {
  getDictionaryDataService,
  createDictionaryEntryService,
  deleteDictionaryEntryService,
} from "../services/dictionary.service.js";

export const getDictionaryData = async (req, res, next) => {
  try {
    const data = await getDictionaryDataService(req.user.id);
    return res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const createDictionaryEntry = async (req, res, next) => {
  try {
    const data = await createDictionaryEntryService(req.user.id, req.body);
    return res.status(201).json({
      success: true,
      message: "Dictionary entry saved successfully.",
      data,
    });
  } catch (err) {
    next(err);
  }
};

export const deleteDictionaryEntry = async (req, res, next) => {
  try {
    await deleteDictionaryEntryService(req.user.id, req.params.id);
    return res.status(200).json({
      success: true,
      message: "Dictionary entry deleted.",
    });
  } catch (err) {
    next(err);
  }
};
