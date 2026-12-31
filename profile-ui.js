const photoPattern = /^data:image\/jpeg;base64,\/9j\//;

export function profileAvatar(name, photo) {
  const avatar = document.createElement('span');
  avatar.className = 'profile-avatar';
  avatar.setAttribute('aria-hidden', 'true');
  if (typeof photo === 'string' && photoPattern.test(photo)) {
    const image = document.createElement('img');
    image.alt = '';
    image.src = photo;
    avatar.append(image);
  } else {
    const initials = name.trim().split(/\s+/).slice(0, 2).map(word => Array.from(word)[0]).join('');
    avatar.textContent = initials.toLocaleUpperCase('ru') || 'П';
  }
  return avatar;
}

export function showProfileLink(link, account) {
  const name = account.displayName || 'Личный кабинет';
  const label = document.createElement('span');
  label.className = 'profile-link-name';
  label.textContent = name;
  link.href = 'account.html?view=cabinet';
  link.classList.remove('header-login');
  link.classList.add('profile-link');
  link.setAttribute('aria-label', 'Личный кабинет' + (account.displayName ? ': ' + account.displayName : ''));
  link.replaceChildren(profileAvatar(account.displayName || '', account.avatar), label);
}

export async function prepareAvatar(file) {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 5 * 1024 * 1024) {
    throw new Error('Выберите JPG, PNG или WebP размером до 5 МБ.');
  }
  let photo;
  try {
    photo = await createImageBitmap(file);
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 160;
    const context = canvas.getContext('2d');
    if (!context) throw new Error();
    const side = Math.min(photo.width, photo.height);
    context.fillStyle = '#102e3e';
    context.fillRect(0, 0, 160, 160);
    context.drawImage(photo, (photo.width - side) / 2, (photo.height - side) / 2, side, side, 0, 0, 160, 160);
    return canvas.toDataURL('image/jpeg', .85);
  } catch {
    throw new Error('Не удалось открыть фотографию. Выберите другой файл.');
  } finally {
    photo?.close();
  }
}
