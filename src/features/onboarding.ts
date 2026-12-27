import { icon } from '../components/icons';
import { escapeHtml, button, asset } from '../components/ui';
import type { AppState } from '../types';

export const onboardingSlides = [
  { eyebrow: '01 / A LITTLE BETTER, EVERY DAY', title: 'Small habits.\nBig little worlds.', text: 'Welcome to HabitIsland. Build a calmer routine, one tiny step at a time.', icon: 'sprout' },
  { eyebrow: '02 / MAKE IT YOURS', title: 'Start with\none small thing.', text: 'Add a habit that feels doable. Check it off daily and watch your real progress grow.', icon: 'habits' },
  { eyebrow: '03 / YOUR ISLAND IS WAITING', title: 'A world that\ngrows with you.', text: 'Meet your starter island now. Earn XP and coins from habits, then buy and place decorations to make it yours.', icon: 'island' }
];

export function onboardingContent(step: number, state: AppState): string {
  const slide = onboardingSlides[step] ?? onboardingSlides[0];
  return `<div class="onboarding"><div class="onboarding__art"><span class="onboarding__orb">${icon(slide.icon, 32)}</span><img src="${asset('./assets/island.svg')}" alt="A cozy floating island with a cottage, pine trees and a pond" width="720" height="540" /></div><div class="onboarding__body"><p class="eyebrow">${escapeHtml(slide.eyebrow)}</p><h2>${escapeHtml(slide.title).replace('\n', '<br>')}</h2><p>${escapeHtml(slide.text)}</p>${step === 2 ? `<label class="field-label" for="onboarding-name">What should we call you? <span>Optional</span></label><input id="onboarding-name" name="name" maxlength="32" autocomplete="given-name" placeholder="Your first name" value="${escapeHtml(state.profile.name)}" />` : ''}<div class="onboarding__dots" aria-label="Step ${step + 1} of 3">${onboardingSlides.map((_, index) => `<span class="${index === step ? 'is-active' : ''}"></span>`).join('')}</div><div class="onboarding__actions">${step > 0 ? button('Back', 'onboarding-back', 'left', 'ghost') : button('Skip', 'onboarding-skip', '', 'ghost')}${button(step === 2 ? 'Let’s grow' : 'Continue', step === 2 ? 'onboarding-finish' : 'onboarding-next', 'arrow')}</div></div></div>`;
}
