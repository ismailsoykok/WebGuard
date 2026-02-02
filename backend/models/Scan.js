const mongoose = require("mongoose");

const scanSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "user", // dikkat: user modelin küçük harf
      required: true
    },
    url: String,
    results: mongoose.Schema.Types.Mixed,
    aiResult: {
      type: mongoose.Schema.Types.Mixed,
      default: {}
    }


  },
  { timestamps: true }
);

module.exports = mongoose.model("Scan", scanSchema);
