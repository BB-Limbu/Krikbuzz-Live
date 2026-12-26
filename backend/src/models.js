import mongoose from 'mongoose';

const { Schema, model } = mongoose;
const userSchema = new Schema({
  name: { type: String, required: true, trim: true, maxlength: 60 },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  passwordHash: { type: String, required: true },
  role: { type: String, enum: ['fan', 'admin'], default: 'fan' }
}, { timestamps: true });

const ballSchema = new Schema({
  matchId: { type: String, index: true, required: true },
  seq: { type: Number, required: true },
  innings: { type: Number, default: 1 },
  over: { type: Number, required: true },
  ballInOver: { type: Number, required: true },
  batter: String, bowler: String,
  runs: { type: Number, default: 0 },
  batRuns: { type: Number, default: 0 },
  extras: { type: Number, default: 0 },
  extraType: { type: String, default: '' },
  wicket: { type: Boolean, default: false },
  wicketType: { type: String, default: '' },
  legal: { type: Boolean, default: true },
  commentary: { type: String, default: '' },
  createdAt: { type: Date, default: Date.now }
}, { timestamps: false });
ballSchema.index({ matchId: 1, seq: 1 }, { unique: true });

const predictionSchema = new Schema({
  matchId: { type: String, required: true, index: true },
  userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  innings: Number, over: Number, bucket: { type: String, enum: ['0-5', '6-10', '11+'] },
  points: { type: Number, default: 0 },
  scored: { type: Boolean, default: false }
}, { timestamps: true });
predictionSchema.index({ matchId: 1, userId: 1, innings: 1, over: 1 }, { unique: true });

const chatSchema = new Schema({
  matchId: { type: String, required: true, index: true },
  userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  name: String, text: { type: String, required: true, maxlength: 500 }
}, { timestamps: true });

const counterSchema = new Schema({ _id: String, seq: { type: Number, default: 0 } });
export const User = mongoose.models.User || model('User', userSchema);
export const Ball = mongoose.models.Ball || model('Ball', ballSchema);
export const Prediction = mongoose.models.Prediction || model('Prediction', predictionSchema);
export const Chat = mongoose.models.Chat || model('Chat', chatSchema);
export const Counter = mongoose.models.Counter || model('Counter', counterSchema);
