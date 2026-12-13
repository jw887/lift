// Short how-to cues for each library exercise and each run type.
// Shown when you tap a workout or an exercise. Keep each line short enough to read mid-set.
// how: setup → movement → the one mistake to avoid.

export const EX_GUIDE = {
  // ── chest ──
  'Bench Press': ['Eyes under the bar, shoulder blades pinched back and down, feet planted.', 'Lower to mid-chest with elbows ~45° from your body, press up and slightly back.', 'Don\'t bounce off the chest or let your bum lift off the bench.'],
  'Incline Bench Press': ['Bench at 30–45°. Shoulder blades back and down.', 'Lower to upper chest, press straight up over the shoulders.', 'Too steep turns it into a shoulder press.'],
  'Decline Bench Press': ['Lock legs under the pads, shoulder blades back.', 'Lower to lower chest, press up over the chest.', 'Use a spotter or safeties — the bar path is awkward to bail.'],
  'Dumbbell Bench Press': ['Kick the dumbbells up off your knees as you lie back. Shoulder blades pinched.', 'Lower until elbows are just below the bench, press up and slightly in.', 'Don\'t flare elbows straight out to the sides.'],
  'Incline Dumbbell Press': ['Bench at 30–45°, dumbbells at shoulder level, palms forward or slightly in.', 'Press up and slightly together, lower under control to a deep stretch.', 'Keep shoulder blades on the bench — don\'t shrug up.'],
  'Dumbbell Fly': ['Lie flat, dumbbells above chest, slight bend in the elbows — keep that bend fixed.', 'Open the arms wide in an arc until you feel the chest stretch, then hug back up.', 'It\'s not a press — don\'t bend the elbows more to move the weight.'],
  'Incline Dumbbell Fly': ['Bench at 30°, slight fixed bend in the elbows.', 'Arc the arms wide to a stretch, then squeeze back together over the upper chest.', 'Go light — the stretch is the point, not the load.'],
  'Cable Fly': ['Pulleys at chest height, one step forward, slight forward lean, soft elbows.', 'Bring hands together in front of the chest in a hugging arc, slow back.', 'Don\'t let the cables yank your arms back past a comfortable stretch.'],
  'Pec Deck': ['Seat so handles are at chest height; back flat on the pad.', 'Squeeze the handles together in front, pause 1 s, open slowly.', 'Don\'t let the stack crash between reps.'],
  'Push-up': ['Hands just wider than shoulders, body a straight line from head to heels.', 'Lower until the chest is a fist from the floor, push back up.', 'Don\'t let the hips sag — squeeze glutes and abs.'],
  'Dips (Chest)': ['Grip the bars, lean the torso forward ~30°, elbows slightly out.', 'Lower until shoulders are just below elbows, press back up.', 'Stop the depth if the front of your shoulder pinches.'],
  // ── back ──
  'Deadlift': ['Bar over mid-foot, shins to bar, flat back, chest up, take the slack out of the bar.', 'Push the floor away, hips and shoulders rise together, stand tall, then hinge down.', 'Never round the lower back — reset between reps if needed.'],
  'Barbell Row': ['Hinge to ~45°, flat back, overhand grip just wider than shoulders.', 'Pull the bar to the lower ribs, elbows back, squeeze, lower under control.', 'Don\'t stand up and swing the weight.'],
  'T-bar Row': ['Straddle the bar, hinge with a flat back, chest up.', 'Pull the handle to your chest, squeeze shoulder blades, lower slowly.', 'Keep the torso angle fixed — no bouncing.'],
  'Rack Pull': ['Bar on pins just below or above the knee, same setup as a deadlift.', 'Drive hips forward to stand tall, lower back to the pins under control.', 'Don\'t lean back at the top.'],
  'Meadows Row': ['Stand side-on to the end of a landmine bar, staggered stance, flat back.', 'Row the sleeve up toward the hip, elbow high and back.', 'Don\'t twist the torso to finish the rep.'],
  'Dumbbell Row': ['One hand and knee on the bench, back flat and parallel to the floor.', 'Pull the dumbbell to the hip (not the chest), lower to a full stretch.', 'Don\'t rotate the torso open to lift heavier.'],
  'Lat Pulldown': ['Thighs locked under the pad, grip just wider than shoulders, slight lean back.', 'Pull the bar to the upper chest, elbows down and back, return slowly to full stretch.', 'Don\'t pull behind the neck or rock with your body.'],
  'Seated Cable Row': ['Feet on the platform, knees soft, sit tall.', 'Pull the handle to the belly button, shoulders back, then let the arms reach forward.', 'Don\'t rock the torso back and forth to move the weight.'],
  'Single-arm Cable Row': ['Stand or sit side-on, cable at chest height, brace the core.', 'Row the handle to the hip, pause, reach forward to a full stretch.', 'Keep the hips square — don\'t twist.'],
  'Face Pull': ['Rope at face height, thumbs facing you, step back until arms are straight.', 'Pull the rope to your face, hands ending beside the ears, elbows high.', 'Go light — this is for shoulder health, not ego.'],
  'Pull-up': ['Overhand grip just wider than shoulders, hang with arms straight.', 'Pull your chest up toward the bar, lower all the way down.', 'No kipping. Use the assisted machine or a band if you can\'t do the reps.'],
  'Chin-up': ['Underhand grip, shoulder-width, hang straight.', 'Pull until the chin clears the bar, lower all the way down.', 'Don\'t cut the bottom half short.'],
  // ── shoulders ──
  'Overhead Press': ['Bar on the front of the shoulders, grip just outside them, squeeze glutes.', 'Press straight up, move your head back then through once the bar passes.', 'Don\'t lean back into a standing incline press.'],
  'Upright Row': ['Grip about shoulder-width (wider is kinder to the shoulders).', 'Pull to lower-chest height, elbows leading.', 'Stop below shoulder height if it pinches.'],
  'Dumbbell Shoulder Press': ['Sit tall, back supported, dumbbells at ear level, palms forward.', 'Press up until arms are nearly straight, lower to ear level.', 'Don\'t arch the lower back off the pad.'],
  'Arnold Press': ['Start with dumbbells at chin height, palms facing you.', 'Rotate palms forward as you press overhead, reverse on the way down.', 'Smooth rotation — don\'t rush it.'],
  'Lateral Raise': ['Stand tall, dumbbells at your sides, slight bend in the elbows.', 'Raise out to the sides to shoulder height, lead with the elbows, lower slowly (2–3 s).', 'Don\'t swing or shrug. Light weight, strict reps.'],
  'Front Raise': ['Dumbbells in front of the thighs, slight elbow bend.', 'Raise to eye level, lower slowly.', 'No body swing.'],
  'Rear Delt Fly': ['Hinge forward with a flat back (or chest on an incline bench).', 'Raise the dumbbells out to the sides, squeeze the back of the shoulders.', 'Lead with the elbows, not the hands. Go light.'],
  'Incline Dumbbell Reverse Fly': ['Chest down on a 30–45° bench, arms hanging.', 'Raise arms out to the sides, squeeze, lower slowly.', 'Don\'t lift the chest off the pad.'],
  'Incline Y Raises': ['Chest down on an incline bench, thumbs up.', 'Raise the arms up and out into a "Y" shape, pause, lower.', 'Very light weight — 1–3 kg is normal.'],
  'Cable Lateral Raise': ['Cable at the lowest setting, stand side-on, handle in the far hand.', 'Raise out to shoulder height, lower slowly.', 'Keep a constant pace — no jerking.'],
  // ── arms ──
  'Barbell Curl': ['Stand tall, shoulder-width grip, elbows pinned at your sides.', 'Curl up, squeeze, lower fully over 2–3 s.', 'No swinging from the hips.'],
  'Preacher Curl': ['Armpits snug on the pad, arms down the pad.', 'Curl up, lower slowly to almost straight.', 'Don\'t drop fast into the bottom — that\'s where biceps get hurt.'],
  'Dumbbell Curl': ['Stand tall, palms forward, elbows at your sides.', 'Curl up, squeeze, lower slowly.', 'Elbows stay still — don\'t let them drift forward.'],
  'Hammer Curl': ['Palms facing each other (neutral grip), elbows at sides.', 'Curl up, lower slowly.', 'No swinging.'],
  'Concentration Curl': ['Sit, elbow braced against the inner thigh.', 'Curl up, squeeze hard, lower fully.', 'Keep the upper arm still.'],
  'Alternating Curl': ['Stand tall, one arm at a time.', 'Curl, rotate the palm up as you lift, lower slowly, switch.', 'Don\'t twist the torso.'],
  'Spider Curl': ['Chest down on an incline bench, arms hanging straight down.', 'Curl up, squeeze, lower fully.', 'Keep the upper arms vertical.'],
  'Cable Curl': ['Cable at the bottom, stand tall, elbows at sides.', 'Curl up, squeeze, lower slowly.', 'Don\'t lean back.'],
  'Incline Curl': ['Sit back on a 45–60° bench, arms hanging behind you.', 'Curl up without moving the elbows, lower to a full stretch.', 'Go lighter than normal curls.'],
  'Skull Crusher': ['Lie flat, bar or dumbbells over the shoulders, arms straight.', 'Bend only at the elbows to lower toward the forehead/behind the head, extend back up.', 'Keep elbows pointing up — don\'t flare.'],
  'Skull Crushers': ['Lie flat, bar or dumbbells over the shoulders, arms straight.', 'Bend only at the elbows to lower toward the forehead/behind the head, extend back up.', 'Keep elbows pointing up — don\'t flare.'],
  'Close-grip Bench Press': ['Grip shoulder-width, shoulder blades back.', 'Lower to lower chest with elbows tucked, press up.', 'Not too narrow — hands touching hurts the wrists.'],
  'Overhead Tricep Extension': ['Hold one dumbbell overhead with both hands, sit or stand tall.', 'Lower behind the head by bending the elbows, extend back up.', 'Keep elbows pointing forward, not out.'],
  'Tricep Kickback': ['Hinge forward, upper arm parallel to the floor and still.', 'Straighten the arm back, squeeze, return.', 'Only the forearm moves.'],
  'Dips (Triceps)': ['Body upright on the bars, elbows tucked back.', 'Lower until elbows are ~90°, press up to straight arms.', 'Stay upright — leaning forward shifts it to chest.'],
  'Weighted Dips': ['Belt or dumbbell between the legs, upright body.', 'Lower to ~90° elbows, press up.', 'Only add weight once bodyweight dips are easy for 10+.'],
  'Tricep Pushdown': ['Cable high, elbows pinned at your sides, slight forward lean.', 'Push down until arms are straight, squeeze, return to ~90°.', 'Elbows don\'t move forward or back.'],
  'Cable Overhead Extension': ['Face away from the cable, rope behind the head, staggered stance.', 'Extend the arms forward and up, return slowly to a stretch.', 'Keep the elbows close to the head.'],
  // ── legs ──
  'Squat': ['Bar on upper back, feet shoulder-width, toes slightly out, brace your core.', 'Sit down between your heels until hips are at or below knees, drive up.', 'Knees track over toes; keep the chest up.'],
  'Front Squat': ['Bar on the front of the shoulders, elbows high.', 'Squat straight down, torso upright, drive up.', 'If elbows drop, the bar rolls — keep them up.'],
  'Romanian Deadlift': ['Stand tall with the bar, soft knees.', 'Push hips back, bar slides down the thighs until a hamstring stretch (about mid-shin), stand up by squeezing glutes.', 'Back stays flat — the hips move, not the spine.'],
  'Sumo Deadlift': ['Wide stance, toes out, grip inside the knees, chest up.', 'Push knees out and the floor away, stand tall.', 'Don\'t let the hips shoot up first.'],
  'Hip Thrust': ['Upper back on the bench edge, bar (padded) over the hips, feet flat.', 'Drive hips up until body is flat from shoulders to knees, pause 1 s.', 'Chin tucked; don\'t overarch the lower back.'],
  'Stiff Legged Deadlift': ['Legs almost straight, bar in front.', 'Hinge at the hips to a hamstring stretch, return.', 'Flat back throughout.'],
  'Dumbbell Hip Thrust': ['Upper back on the bench, dumbbell on the hips.', 'Drive the hips up, squeeze glutes at the top, lower.', 'Push through the heels.'],
  'Dumbbell Stiff Legged Deadlift': ['Dumbbells in front of the thighs, near-straight legs.', 'Hinge at the hips, dumbbells close to the legs, to a hamstring stretch, return.', 'Flat back throughout.'],
  'Bulgarian Split Squat': ['Rear foot on a bench, front foot far enough forward that the knee stays roughly over the foot.', 'Drop the back knee straight down, drive up through the front heel.', 'Expect it to be hard on balance — hold a rack with one hand if needed.'],
  'Lunges': ['Stand tall, step forward a long stride.', 'Lower the back knee toward the floor, push back up.', 'Front knee stays in line with the toes.'],
  'Step-up': ['Box at knee height, whole foot on the box.', 'Drive up through the top leg, step down slowly.', 'Don\'t push off with the bottom foot.'],
  'Leg Press': ['Feet shoulder-width, mid-platform; back and bum flat on the pad.', 'Lower until knees are ~90° (or as deep as your lower back stays down), press up.', 'Never lock the knees out hard at the top.'],
  'Hack Squat': ['Shoulders under the pads, feet mid-platform.', 'Squat down to at least 90°, drive up.', 'Keep the heels down.'],
  'Leg Curl': ['Pad just above the heels, knees lined up with the machine pivot.', 'Curl the heels toward the bum, pause, lower slowly.', 'Hips stay down on the pad.'],
  'Leg Extension': ['Knees lined up with the pivot, pad on the lower shin.', 'Straighten the legs, squeeze the quads 1 s, lower slowly.', 'No kicking — control both ways.'],
  'Calf Raise': ['Balls of the feet on the edge, heels hanging.', 'Drop the heels to a deep stretch (pause 1 s), rise as high as possible (pause 1 s).', 'No bouncing — calves need the pauses.'],
  'Sissy Squat': ['Hold something for balance, rise on the toes.', 'Lean back and let the knees travel forward, lower, then drive back up.', 'Start bodyweight only.'],
  // ── core ──
  'Plank': ['Forearms under shoulders, body in a straight line.', 'Squeeze glutes and abs; breathe normally. Reps = seconds held.', 'Don\'t let the hips sag or pike up.'],
  'Crunch': ['Lie down, knees bent, hands by the head.', 'Curl the ribs toward the hips, lift the shoulder blades, lower slowly.', 'Don\'t pull on your neck.'],
  'Hanging Leg Raise': ['Hang from a bar (or use the captain\'s chair).', 'Raise knees/legs by curling the pelvis up, lower slowly.', 'No swinging.'],
  'Cable Crunch': ['Kneel facing the cable, rope beside your head.', 'Crunch down by curling the spine, elbows toward the knees.', 'Hips stay still — the abs do the work.'],
  'Ab Wheel Rollout': ['Kneel, hands on the wheel under the shoulders.', 'Roll out as far as you can keep a flat back, pull back with the abs.', 'Stop before the lower back sags.'],
  'Reverse Fly': ['Hinge forward with a flat back or use the rear-delt machine.', 'Open the arms out to the sides, squeeze the upper back.', 'Lead with the elbows. Go light.'],
};

// Rest between sets, by type of lift.
export function restFor(ex) {
  if (ex.equip === 'barbell' || ex.repMax <= 8) return '2–3 min';
  if (ex.muscle === 'abs' || ex.muscle === 'core') return '45–60 s';
  return '60–90 s';
}

// ── runs ──
// Picked from the title/detail of a scheduled run. pace = key in your training paces.
const RUN_TYPES = [
  { re: /race/i, kind: 'race', name: 'Race', pace: 'goal', steps: [
    'Eat 2–3 h before; toilet early. Warm up 10 min easy jog + 4 short strides.',
    'First 3 km a little SLOWER than goal pace — the adrenaline will lie to you.',
    'Settle into goal pace; take a gel/water every ~5 km.',
    'Last 5 km: if you still feel good, push.'] },
  { re: /test|time trial|\btt\b/i, kind: 'test', name: 'Fitness test', pace: null, steps: [
    'Warm up 10–15 min easy + 4 × 20 s strides.',
    'Run the test distance as fast as you can hold evenly — start controlled, finish hard.',
    'Cool down 10 min easy. Tick it off so your paces can be updated.'] },
  { re: /interval|repeat|reps|\d+\s*[x×]\s*\d/i, name: 'Intervals', pace: 'interval', steps: [
    'Warm up 10–15 min easy jog.',
    'Run each rep at interval pace — hard but controlled, the last rep as fast as the first.',
    'Recover between reps with a slow jog or walk (as written in the plan).',
    'Cool down 10 min easy.'] },
  { re: /tempo|threshold/i, name: 'Tempo run', pace: 'tempo', steps: [
    'Warm up 10–15 min easy.',
    'Tempo block at "comfortably hard": you can say a few words, not sentences.',
    'Cool down 10 min easy.'] },
  { re: /long/i, name: 'Long run', pace: 'easy', steps: [
    'Go slow — at easy pace you should be able to talk in full sentences.',
    'Bring water; take a drink every ~20–30 min, a gel after ~60 min if over 75 min total.',
    'Time on feet matters more than pace. Walking a few steps on hills is fine.'] },
  { re: /recovery/i, name: 'Recovery run', pace: 'easy', steps: [
    'Very easy — slower than your normal easy pace is fine.',
    'Keep it short. If your legs are heavy, walk-jog is OK.'] },
  { re: /stride/i, name: 'Easy run + strides', pace: 'easy', steps: [
    'Run the distance at easy (chatty) pace.',
    'At the end: 4–6 × 20 s strides — build to fast-but-relaxed, walk back to recover.'] },
  { re: /.*/, name: 'Easy run', pace: 'easy', steps: [
    'Easy, conversational pace — you could talk in full sentences.',
    'If your heart rate or breathing climbs, slow down. Easy days make hard days work.'] },
];
export function runGuide(it) {
  const txt = `${it.title || ''} ${it.detail || ''}`;
  if (it.kind === 'race') return RUN_TYPES[0];
  if (it.kind === 'test') return RUN_TYPES[1];
  return RUN_TYPES.slice(2).find(t => t.re.test(txt));
}

export const LIFT_WARMUP = [
  '5 min easy cardio (bike, rower or brisk walk).',
  'First exercise: 1–2 light warm-up sets — about 50% × 10, then 75% × 4. These aren\'t logged.',
  'Then do the working sets below. Leave 1–2 reps in the tank on each set.',
];
